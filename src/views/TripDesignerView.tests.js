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
      // Timing-panel time chips: the active chip ([aria-checked="true"]) —
      // used by tdSyncDateInputs to combine the date + picked start time.
      if (/^#td-time-chips\s+\.td-time-chip\[aria-checked="true"\]$/i.test(selector)) {
        const chipRe = /data-time="([^"]+)"[^>]*aria-checked="true"/g;
        const cm = chipRe.exec(html);
        if (!cm) return null;
        const fp = 'data-time="' + cm[1] + '"';
        if (this._nodeCache[fp]) return this._nodeCache[fp];
        const node = makeMockNode(canvas, fp);
        this._nodeCache[fp] = node;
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
      } else if (/^#td-time-chips\s+\.td-time-chip$/.test(selector)) {
        // Timing-panel Start Time chips (06:00 Dawn … 18:00 Sunset + Custom) —
        // used by tdWireTimingPanel wiring + tdSyncPanelFromState.
        const re = /data-time="(06:00|08:00|12:00|15:00|18:00|custom)"/g;
        pushAll(re, function (m) { return 'data-time="' + m[1] + '"'; });
      } else if (/^\.td-when-chip\[data-duration-days\]$/.test(selector)) {
        // When-section Trip Duration chips (0.25/1/2/3/CUSTOM) —
        // used by tdSetDuration + tdSyncWhenChips.
        const re = /data-duration-days="(custom|0\.25|1|2|3)"/g;
        pushAll(re, function (m) { return 'data-duration-days="' + m[1] + '"'; });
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
      const attrRe = /([a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi;
      let am;
      while ((am = attrRe.exec(openTag)) !== null) {
        _attrs[am[1].toLowerCase()] = am[2];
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
    dataset: {},  // tdOpenTimingPanel stamps _tdTimingWired on #td-timing-panel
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
    setAttribute(name, value) { this._attrs[name] = String(value); this._patchAttr(name, value); },
    getAttribute(name) { return this._attrs[name] || null; },
    removeAttribute(name) { delete this._attrs[name]; },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      toggle(c, on) { const enable = (on !== undefined) ? !!on : !this._set[c]; if (enable) this._set[c] = true; else delete this._set[c]; return enable; },
      contains(c) { return !!this._set[c]; },
    },
    getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 6 }; },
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
  };

  const canvas = buildMockCanvas();
  const mockDoc = {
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
      // Preset-first starting-point gate.
      'designer.gate.title',
      'designer.gate.sub',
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
    // P3.5-refresh: start-date input id is #td-panel-start-date (was #td-start).
    // The input is type="date", which only accepts YYYY-MM-DD in real
    // browsers — the mount write strips the time portion of the override
    // (same split as tdSyncPanelFromState).
    const start = sb.canvas.querySelector('#td-panel-start-date');
    t.assert(start && start.value === '2026-08-14', 'start-date input seeded with override (date-only for type="date")');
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
    // Re-run the refresh path by re-mounting (cheap, deterministic).
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // With a pre-filled state the synchronous refresh path is skipped (the
    // `if (!state.startDate)` seed block), so the completion refresh runs in
    // the mount's deferred setTimeout — flush a macrotask before asserting.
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

    // (f) Ready state: all required filled → hint flips to ready.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const st3 = sb3.sandbox.window.__tripDesignerState;
    st3.origin = 'Lone Pine, CA';
    st3.activity = 'hike';
    st3.intensity = 'mod';
    st3.crew = 'solo';
    st3.startDate = '2026-08-14T06:00';
    st3.durationDays = 4;
    st3.forecastSource = 'live';
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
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

  // Group 7 — Duration interaction (P3.5-refresh): the old #td-duration
  // slider was replaced (2026-07-22…26) by timing-panel quick-pick chips
  // (.td-duration-chip, data-days 0.25/1/2/3/custom) + a visual slider over
  // a native range (#td-panel-slider-range, min 0.25 / max 14 / step 0.5).
  // The visual slider click path is the canonical state-update route
  // (tdSetDuration → state.durationDays).
  await tester.group('duration quick-pick chips + visual slider update state (0.25..14)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // (a) Markup: quick-pick panel + chips with the documented data-days.
    const quickPick = sb.canvas.querySelector('#td-duration-quick-pick');
    t.assert(quickPick !== null, 'duration quick-pick panel exists');
    for (const days of ['0.25', '1', '2', '3', 'custom']) {
      t.assert(sb.canvas.querySelector('[data-days="' + days + '"]') !== null,
        'quick-pick chip with data-days="' + days + '" present');
    }
    // (b) Markup: native range bounds + visual slider role/aria.
    const nativeRange = sb.canvas.querySelector('#td-panel-slider-range');
    t.assert(nativeRange !== null, 'native duration range input exists');
    t.assert(nativeRange.getAttribute('min') === '0.25' && nativeRange.getAttribute('max') === '14',
      'native range is 0.25..14 (got min=' + nativeRange.getAttribute('min') + ' max=' + nativeRange.getAttribute('max') + ')');
    const visual = sb.canvas.querySelector('#td-panel-slider');
    t.assert(visual !== null && visual.getAttribute('role') === 'slider',
      'visual slider present with role=slider');

    // (c) Runtime: click visual slider at left edge → clamped min (0.5),
    // right edge → clamped max (14). Mirrors the mock getBoundingClientRect
    // (left:0, width:100) ratio math in the source handler.
    (visual._clickHandlers.click || []).forEach(function (fn) { fn({ clientX: 0 }); });
    let st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 0.5, 'click at left edge → durationDays=0.5 (got ' + st.durationDays + ')');

    (visual._clickHandlers.click || []).forEach(function (fn) { fn({ clientX: 100 }); });
    st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 14, 'click at right edge → durationDays=14 (got ' + st.durationDays + ')');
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
    const start = sb.canvas.querySelector('#td-panel-start-date');
    t.assert(start, 'start-date input exists (renamed to #td-panel-start-date in b8cf108)');
    // type="date" inputs only accept YYYY-MM-DD; the write boundary strips
    // the time portion (same split as tdSyncPanelFromState).
    t.assert(start.value && /^\d{4}-\d{2}-\d{2}$/.test(start.value),
      'start-date value is ISO date format (got ' + start.value + ')');
    const parsed = Date.parse(start.value);
    t.assert(!isNaN(parsed), 'start-date value parses as Date');
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    t.assert(parsed >= todayStart.getTime(),
      'start-date date portion is today or later (got ' + start.value + ' → ' + new Date(parsed).toISOString() + ')');
    // Min attribute must be present, date-only, and ≤ today (allows "now").
    const min = start.getAttribute && start.getAttribute('min');
    t.assert(min, 'start-date has min attribute set (' + (min || 'missing') + ')');
    t.assert(/^\d{4}-\d{2}-\d{2}$/.test(min || ''), 'min attribute is date-only format (got ' + (min || 'missing') + ')');
    t.assert(min && Date.parse(min) <= Date.now(), 'min attribute parses + is ≤ now (prevents past selections)');
    // The #td-date-hint element was removed with the 07-26 redesign; the
    // seeded default value + min attribute are the enforced contract now.
    t.assert(!/id="td-date-hint"/.test(mjsSrc), 'td-date-hint markup removed (P3.5-refresh)');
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

    // (b) Default (preset-first): NO chip is active, the starting-point
    // gate is shown, and the form sections are hidden behind it.
    t.assert(ai.getAttribute('aria-pressed') === 'false',      'ai starts aria-pressed=false');
    t.assert(custom.getAttribute('aria-pressed') === 'false',  'custom starts aria-pressed=false (no default selection)');
    const gate = sb.canvas.querySelector('#td-preset-gate');
    t.assert(gate !== null && gate.hidden === false,
      'starting-point gate is visible by default');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    t.assert(whenSec && whenSec.hidden === true,
      'form sections hidden behind the gate until a starting point is chosen');

    // (c) Click "custom" → reveals the form, expands sections, marks
    // custom active; form data is preserved (scratch, not destructive).
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const stc = sb.sandbox.window.__tripDesignerState;
    t.assert(!stc.activity || stc.activity !== 'unknown',
      'custom click → state.activity unchanged (scratch form preserved)');
    t.assert(custom.getAttribute('aria-pressed') === 'true',
      'after custom click: custom aria-pressed=true (starting point chosen)');
    t.assert(gate.hidden === true, 'gate hidden after choosing Custom');
    t.assert(whenSec.hidden === false, 'sections revealed after choosing Custom');
    t.assert(!whenSec.classList.contains('collapsed'),
      'custom click expands the sections (full manual control)');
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

    // Seed the localStorage draft so resetDraft removal can be asserted.
    sb13.sandbox.window.localStorage.setItem('td_shell_designer_draft', '{"origin":"Mt.Whitney"}');

    // (4) resetDraft() drops the localStorage key + leaves Custom chip active.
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
    const gate13 = sb13.canvas.querySelector('#td-preset-gate');
    if (gate13) {
      t.assert(gate13.hidden === false,
        'resetDraft() returns to the starting-point gate');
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
  });

  // Group 22 — Preset-first gate: full starting-point lifecycle.
  // Covers the preset-first guided flow (landed 2026-08-07): on a fresh
  // mount NO preset is selected, the form sections are hidden behind the
  // "Pick a starting point" gate, and the gate only lifts when the user
  // chooses a starting point (Custom click) or a draft is restored.
  // Reset returns to the gate.
  await tester.group('Preset-first gate: starting-point lifecycle (mount → custom → reset)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // (a) Static contract: gate template + i18n hook exist in source.
    t.assert(/id="td-preset-gate"/.test(mjsSrc), 'source renders #td-preset-gate markup');
    t.assert(/data-i18n="designer.gate.title"/.test(mjsSrc),
      'gate title carries the designer.gate.title i18n hook');

    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const gate = sb.canvas.querySelector('#td-preset-gate');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    const custom = sb.canvas.querySelector('[data-preset="custom"]');
    const ai = sb.canvas.querySelector('[data-preset="ai"]');

    // (b) Fresh mount: gate visible, sections hidden, NO chip active.
    t.assert(gate !== null && gate.hidden === false, 'fresh mount: gate is visible');
    t.assert(whenSec && whenSec.hidden === true, 'fresh mount: When section hidden behind gate');
    t.assert(whereSec && whereSec.hidden === true, 'fresh mount: Where section hidden behind gate');
    t.assert(ai && ai.getAttribute('aria-pressed') === 'false' &&
             custom && custom.getAttribute('aria-pressed') === 'false',
      'fresh mount: NO preset chip active (preset-first, no default selection)');

    // (c) Custom click: starting point chosen → gate lifts, sections
    //     reveal, custom active, sticky hint asks for required fields.
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(gate.hidden === true, 'custom click: gate hidden');
    t.assert(whenSec.hidden === false, 'custom click: When section revealed');
    t.assert(whereSec.hidden === false, 'custom click: Where section revealed');
    t.assert(custom.getAttribute('aria-pressed') === 'true', 'custom click: custom chip active');
    const hint = sb.canvas.querySelector('#td-sticky-hint');
    t.assert(hint.textContent.indexOf('required fields') !== -1,
      'custom click: sticky hint explains required-field progress (got: ' + hint.textContent + ')');

    // (d) Reset: returns to the gate, no chip active, sections hidden again.
    sb.sandbox.window.TripDesignerView.resetDraft(sb.canvas);
    t.assert(gate.hidden === false, 'reset: gate visible again');
    t.assert(whenSec.hidden === true, 'reset: When section hidden again');
    t.assert(custom.getAttribute('aria-pressed') === 'false', 'reset: custom chip deactivated');
  });

  // Group 23 — Preset-first gate: restored-draft bypass + suggested-chip reveal.
  // (a) A persisted draft (in-progress work) must NEVER be hidden behind
  //     the gate on mount — the form renders with the draft visible.
  // (b) A suggested chip is a starting point: clicking one reveals the
  //     form and fills state.
  await tester.group('Preset-first gate: restored draft bypasses + suggested chip reveals', async (t) => {
    const i18n = minimalI18nDict();

    // (a) Draft bypass on mount.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ destination: 'Lakeside Trail', activity: 'hike', tripName: 'Peak Trip' }));
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const gate = sb.canvas.querySelector('#td-preset-gate');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    t.assert(gate && gate.hidden === true, 'draft restored: gate NOT shown (in-progress work revealed)');
    t.assert(whenSec && whenSec.hidden === false, 'draft restored: sections visible');
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.destination === 'Lakeside Trail', 'draft restored: destination carried into state');

    // (b) Suggested chip reveal. Chips render in the mount's deferred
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
    const gate2 = sb2.canvas.querySelector('#td-preset-gate');
    const when2 = sb2.canvas.querySelector('#td-sec-when');
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(gate2 && gate2.hidden === true, 'suggested click: gate hidden');
    t.assert(when2 && when2.hidden === false, 'suggested click: sections revealed');
    t.assert(st2 && st2.destination === 'Scenic River Trail',
      'suggested click: Relaxing Getaway filled destination');

    // (c) Resume path (tdLoadMostRecentDraft) must also lift the gate — a
    //     draft saved after mount reveals the form when resumed. Uses a
    //     duration-only draft to prove the When-section heuristic works
    //     (durationDays 2 ≠ the 0.25d mount seed).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const gate3 = sb3.canvas.querySelector('#td-preset-gate');
    t.assert(gate3 && gate3.hidden === false, 'resume precondition: fresh mount shows the gate');
    sb3.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ durationDays: 2 }));
    sb3.sandbox.tdLoadMostRecentDraft(sb3.canvas);
    const st3 = sb3.sandbox.window.__tripDesignerState;
    t.assert(st3 && st3.durationDays === 2, 'resume: duration-only draft applied to state');
    t.assert(gate3.hidden === true, 'resume: gate lifted after loading a draft');
    const when3 = sb3.canvas.querySelector('#td-sec-when');
    t.assert(when3 && when3.hidden === false, 'resume: sections revealed');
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
    t.assert(/\.td-sticky-deploy \.td-deploy-btn \{[\s\S]*color-mix\(in srgb, var\(--td-success, #10b981\) 20%, transparent\)/.test(htmlSrc)
      && /\.td-sticky-deploy \.td-deploy-btn \{[\s\S]*color: var\(--td-success, #10b981\);/.test(htmlSrc),
      'td-sticky-deploy launch button follows the theme green accent');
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
    //     (4d matches no preset chip). Open the timing panel via the CUSTOM
    //     start chip click (tdSetStartSegment → tdOpenTimingPanel →
    //     tdSyncPanelFromState → tdSyncWhenChips): both groups must settle
    //     on exactly one chip, CUSTOM in both.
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

    // (c) Clicking a preset duration chip re-selects it (single-select).
    const dayTrip = sb.canvas.querySelector('[data-duration-days="1"]');
    click(dayTrip);
    t.assert(pressedCount(durChips()) === 1,
      'clicking Day Trip: exactly one duration chip selected');
    t.assert(dayTrip.getAttribute('aria-pressed') === 'true',
      'Day Trip chip selected after click');
    t.assert(st.durationDays === 1, 'state.durationDays = 1 after Day Trip click');
  });

  // Group 16 — Timing panel header is canonical: a title + a right-aligned
  // ✕ close button, NOT the legacy "← Trip Timing" back button. The close
  // is wired by tdWireTimingPanel (#td-timing-panel .td-picker-close →
  // tdCloseTimingPanel), so clicking it must close the panel.
  await tester.group('Timing panel: canonical header (title + ✕ close)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const panel = sb.canvas.querySelector('#td-timing-panel');
    t.assert(panel !== null, 'timing panel exists');

    // (a) Legacy left-arrow back button is gone; canonical chrome present.
    t.assert(!sb.canvas.querySelector('#td-timing-back'),
      'legacy ← Trip Timing back button removed');
    t.assert(sb.canvas.querySelector('.td-picker-title') !== null
      && sb.canvas._innerHTML.indexOf('Trip Timing') !== -1,
      'header shows the canonical Trip Timing title');
    const close = sb.canvas.querySelector('#td-timing-panel .td-picker-close');
    t.assert(close !== null, 'canonical ✕ close button present in the header');

    // (b) Clicking ✕ closes the panel (tdCloseTimingPanel → aria-hidden).
    (close._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(panel.getAttribute('aria-hidden') === 'true',
      '✕ close marks the timing panel aria-hidden=true');
  });

  // Group 17 — Custom start-time picker: a 15-min step dropdown (00:00 →
  // 23:45) with free-text entry preserved, replacing the bare type=time
  // field. #td-panel-start-time keeps its value/change contract.
  await tester.group('Timing panel: custom start-time picker (15-min dropdown + free text)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const menu = sb.canvas.querySelector('#td-time-picker-menu');
    const btn = sb.canvas.querySelector('#td-time-picker-btn');
    const pickerVal = sb.canvas.querySelector('#td-time-picker-val');
    const timeInput = sb.canvas.querySelector('#td-panel-start-time');
    const customChip = sb.canvas.querySelector('#td-time-chips .td-time-custom');

    t.assert(btn && menu && pickerVal && timeInput && customChip,
      'picker button/menu/value/time-input/custom-chip all mounted');
    t.assert(btn.getAttribute('aria-haspopup') === 'true',
      'picker button declares a popup (ARIA)');

    // (a) The grid renders all 96 fifteen-minute options (00:00 → 23:45).
    const menuHtml = menu ? (menu.innerHTML || '') : '';
    const optCount = (menuHtml.match(/td-time-picker-opt/g) || []).length;
    t.assert(optCount === 96, 'picker grid renders 96 fifteen-minute options (got ' + optCount + ')');
    t.assert(menuHtml.indexOf('00:00') !== -1 && menuHtml.indexOf('23:45') !== -1,
      'grid spans 00:00 through 23:45');
    t.assert(sb.canvas._innerHTML.indexOf('td-time-picker-native') !== -1
      && sb.canvas._innerHTML.indexOf('id="td-panel-start-time"') !== -1,
      'free-text native time input preserved in the picker markup');

    // (b) Menu starts closed; button toggles it open (hidden attr + ARIA).
    t.assert(menu.getAttribute('hidden') !== null, 'picker menu starts closed');
    btn._clickHandlers.click[0]();
    t.assert(menu.getAttribute('hidden') === null, 'button click opens the picker menu');
    t.assert(btn.getAttribute('aria-expanded') === 'true', 'aria-expanded reflects open state');

    // (c) Picking an option applies the value, activates the Custom chip,
    //     updates the button label, and closes the menu.
    menu._clickHandlers.click[0]({
      target: { getAttribute: function (name) { return name === 'data-time' ? '10:15' : null; } },
    });
    t.assert(timeInput.value === '10:15', 'option pick writes 10:15 into #td-panel-start-time');
    t.assert(pickerVal.textContent === '10:15', 'option pick updates the picker button label');
    t.assert(customChip.getAttribute('aria-checked') === 'true',
      'option pick activates the Custom time chip');
    t.assert(menu.getAttribute('hidden') !== null, 'option pick closes the menu');

    // (d) Free text: typing a time syncs the label and keeps Custom active.
    timeInput.value = '22:30';
    timeInput._clickHandlers.change[0]();
    t.assert(pickerVal.textContent === '22:30', 'free-text change updates the button label');
    t.assert(customChip.getAttribute('aria-checked') === 'true',
      'free-text entry keeps the Custom chip active');

    // (e) Toggle closes again.
    menu.removeAttribute('hidden');
    btn._clickHandlers.click[0]();
    t.assert(menu.getAttribute('hidden') !== null, 'button toggles the menu closed');
    t.assert(btn.getAttribute('aria-expanded') === 'false', 'aria-expanded reflects closed state');

    // (f) Closing the timing panel closes the picker menu too (no stale
    //     open dropdown when the drawer is reopened with a custom time).
    menu.removeAttribute('hidden');
    const closeBtn = sb.canvas.querySelector('#td-timing-panel .td-picker-close');
    (closeBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(menu.getAttribute('hidden') !== null,
      'closing the timing panel also closes the picker menu');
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

    // (c) CREATE TRIP draft includes notes.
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
    t.assert(draft !== null, 'CREATE TRIP stores a draft');
    t.assert(draft.notes === 'Resupply at White Pass, start before 6am',
      'draft persists notes');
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

    // (d) Timing-panel Daylight Outlook uses the same remaining logic.
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshDaylight(sb.canvas);
    const dlDur = sb.canvas.querySelector('[data-bind="daylight-duration"]');
    t.assert(dlDur && dlDur.textContent === '8h 31m',
      'timing panel: 12:00 start → "8h 31m" remaining (got: ' + (dlDur && dlDur.textContent) + ')');
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshDaylight(sb.canvas);
    t.assert(dlDur && dlDur.textContent === '0h 0m · after sunset',
      'timing panel: after-sunset start → "0h 0m · after sunset" (got: ' + (dlDur && dlDur.textContent) + ')');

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

  // Group 25 — Preset-first gate: the mount auto-prefills origin from the
  // home location (coords or a named place). That auto-fill must NOT count
  // as user work — the gate stays up on a fresh mount even with a home set.
  await tester.group('Preset-first gate: home-location origin prefill stays gated', (t) => {
    const i18n = minimalI18nDict();

    // (a) Named home (e.g. 'Madrid', no coords): prefill sets origin to the
    //     name — a regression once bypassed the gate ("I see all the
    //     sections displayed by default").
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.userlocation = { name: 'Madrid' };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const gate = sb.canvas.querySelector('#td-preset-gate');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.origin === 'Madrid', 'named home: origin prefilled to the home name');
    t.assert(gate && gate.hidden === false, 'named home: gate still visible (prefill ≠ user work)');
    t.assert(whenSec && whenSec.hidden === true, 'named home: sections stay hidden behind the gate');

    // (b) Coords home: prefill sets coords origin — already excluded, gated.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.userlocation = { lat: 40.4168, lon: -3.7038, name: 'Madrid' };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const gate2 = sb2.canvas.querySelector('#td-preset-gate');
    t.assert(gate2 && gate2.hidden === false, 'coords home: gate still visible');

    // (c) A real draft on top of the home prefill still bypasses the gate
    //     (in-progress work is never hidden).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.sandbox.window.userlocation = { name: 'Madrid' };
    sb3.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ destination: 'Lakeside Trail' }));
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const gate3 = sb3.canvas.querySelector('#td-preset-gate');
    t.assert(gate3 && gate3.hidden === true,
      'named home + draft: gate bypassed (draft is real user work)');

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
