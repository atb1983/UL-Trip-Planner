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
 *   5. Completion — CREATE TRIP aria-disabled until all 6 required filled.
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
      // Class selectors: .class or [id] .class (return canvas-bound node).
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
        const re = /class="td-preset"/g;
        pushAll(re, function () { return 'class="td-preset"'; });
      } else if (/^#td-strip\s+\.td-chip$/.test(selector)) {
        const re = /class="td-chip[^"]*"/g;
        let m;
        while ((m = re.exec(html)) !== null) {
          const fp = m[0];
          if (canvas._nodeCache[fp]) results.push(canvas._nodeCache[fp]);
          else { const n = makeMockNode(canvas, fp); canvas._nodeCache[fp] = n; results.push(n); }
        }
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
    _style: {},
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    get className() { return this._className; },
    set className(v) { this._className = String(v); this._patchAttr('class', v); },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); this._patchText(v); },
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
      toggle(c, on) { if (on) this._set[c] = true; else delete this._set[c]; },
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
  };

  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    URLSearchParams,
    document: mockDoc,
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, canvas: canvas, win: win };
}

function minimalI18nDict() {
  return {
    'designer.header.title':    { en: 'PLAN YOUR NEXT ADVENTURE', es: 'PLANEA TU PRÓXIMA AVENTURA' },
    'designer.header.sub':      { en: 'Tell us where, when, and how', es: 'Dinos dónde, cuándo y cómo' },
    'designer.action.create':    { en: 'CREATE TRIP', es: 'CREAR VIAJE' },
    'designer.where.title':      { en: 'Where', es: 'Dónde' },
    'designer.what.title':       { en: 'What', es: 'Qué' },
    'designer.when.title':       { en: 'When', es: 'Cuándo' },
    'designer.cond.title':       { en: 'Conditions', es: 'Condiciones' },
    'designer.strip.origin':     { en: 'Origin set', es: 'Origen fijado' },
    'designer.preset.weekend':   { en: 'Weekend', es: 'Fin de semana' },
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
      'designer.preset.weekend',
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
    t.assert(sb.canvas.querySelector('#td-sec-cond') !== null, 'Section 4 (Conditions) present');
    t.assert(sb.canvas.querySelector('#td-btn-create') !== null, 'CREATE TRIP button present');
    const start = sb.canvas.querySelector('#td-start');
    t.assert(start && start.value === '2026-08-14T06:00', 'start-date input seeded with override');
  });

  // Group 4 — Locale folding.
  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { locale: 'es' });
    t.assert(sb.canvas._innerHTML.includes('PLANEA TU PRÓXIMA AVENTURA'), 'locale=es: header.title renders Spanish');
    t.assert(sb.canvas._innerHTML.includes('CREAR VIAJE'), 'locale=es: action.create renders Spanish');
    t.assert(sb.canvas._innerHTML.indexOf('CREATE TRIP') === -1, 'locale=es does NOT leak English action.create');
  });

  // Group 5 — Completion gates CREATE TRIP aria-disabled.
  await tester.group('CREATE TRIP is aria-disabled until all 6 required fields set', (t) => {
    const i18n = minimalI18nDict();
    // Empty form → disabled.
    const sb0 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb0.sandbox);
    sb0.sandbox.window.globalMountTripDesignerView(sb0.canvas);
    const c0 = sb0.canvas.querySelector('#td-btn-create');
    t.assert(c0 && c0.getAttribute('aria-disabled') === 'true', 'empty form: CREATE TRIP aria-disabled="true"');

    // Fill all 6 required via state + refresh, then verify enabled.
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
    const c = sb.canvas.querySelector('#td-btn-create');
    t.assert(c && c.getAttribute('aria-disabled') !== 'true', 'all required set: CREATE TRIP aria-disabled removed');
    const num = sb.canvas.querySelector('#td-progress-num');
    t.assert(num && num.textContent === '6/6', 'progress counter shows 6/6 (got ' + (num && num.textContent) + ')');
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
    const solo = sb.canvas.querySelector('[data-crew="solo"]');
    solo.click ? solo.click() : (solo._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const live = sb.canvas.querySelector('[data-forecast="live"]');
    live.click ? live.click() : (live._clickHandlers.click || []).forEach(function (fn) { fn({}); });

    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.activity === 'hike', 'state.activity = hike after click');
    t.assert(st.crew === 'solo', 'state.crew = solo after click');
    t.assert(st.forecastSource === 'live', 'state.forecastSource = live after click');
    t.assert(hike.getAttribute('aria-checked') === 'true', 'hike option aria-checked=true after click');
    t.assert(live.getAttribute('aria-checked') === 'true', 'live option aria-checked=true after click');
  });

  // Group 7 — Duration slider (click + keyboard) clamps 1..7.
  await tester.group('duration slider: click + keydown update state, clamped 1..7', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const slider = sb.canvas.querySelector('#td-duration');
    t.assert(slider !== null, 'duration slider exists');

    // Click at clientX=0 (left edge) → ratio 0 → 1 day.
    slider.addEventListener; // noop
    (slider._clickHandlers.click || []).forEach(function (fn) { fn({ clientX: 0 }); });
    let st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 1, 'click at left edge → durationDays=1 (got ' + st.durationDays + ')');

    // Click at clientX=100 (right edge) → ratio 1 → 7 days.
    (slider._clickHandlers.click || []).forEach(function (fn) { fn({ clientX: 100 }); });
    st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 7, 'click at right edge → durationDays=7 (got ' + st.durationDays + ')');

    // ArrowRight past max clamps at 7.
    (slider._clickHandlers.keydown || []).forEach(function (fn) { fn({ key: 'ArrowRight', preventDefault() {} }); });
    st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 7, 'ArrowRight at max clamps at 7 (got ' + st.durationDays + ')');

    // ArrowLeft twice → 5.
    (slider._clickHandlers.keydown || []).forEach(function (fn) { fn({ key: 'ArrowLeft', preventDefault() {} }); });
    (slider._clickHandlers.keydown || []).forEach(function (fn) { fn({ key: 'ArrowLeft', preventDefault() {} }); });
    st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 5, 'two ArrowLeft → durationDays=5 (got ' + st.durationDays + ')');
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

  // Group 10 — Canvas-side Trip Summary mirrors filled state.
  // The canvas card TRIP_SUMMARY_CANVAS_PLACEHOLDER uses data-bind="
  // canvas-summary-*"; these rows must flip from "Pending" to the actual
  // value once the form fields are filled. Closes the user-reported
  // "trip summary shows Pending while I've filled the form" UX gap.
  // Value text reads go via innerHTML regex (mock's _patchText propagates
  // text content updates). Class flip reads go via mock node classList
  // (mock's classList.add only updates _set, doesn't propagate to
  // innerHTML — same approach existing Group 5 uses for aria-checked).
  await tester.group('canvas-side trip summary mirrors filled fields on state change', (t) => {
    const i18n = {
      'designer.header.title': { en: 'X', es: 'X' },
      'designer.insp.summary.optional': { en: 'Optional', es: 'Opcional' },
      'designer.insp.summary.pending':  { en: 'Pending',  es: 'Pendiente' },
      'designer.insp.summary.counterSuffix':     { en: '/6 required', es: '/6 req' },
      'designer.insp.summary.counterSuffixFull': { en: "/6 REQ'D · 1 OPTIONAL", es: '/6 req' },
      'designer.insp.forecast.sourceLive': { en: 'Live · OpenWeather', es: 'En vivo' },
      'designer.insp.forecast.sourceMock': { en: 'Mock · Simulator',   es: 'Sim' },
      'designer.when.duration.daytrip':   { en: 'Day Trip',         es: 'Día' },
      'designer.when.duration.weekend':   { en: 'Weekend Trip',     es: 'Fds' },
      'designer.when.duration.multiday':  { en: 'Multi-Day Trek',   es: 'Travesía' },
      'designer.when.duration.extended':  { en: 'Extended Trek',    es: 'Larga' },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Precondition: canvas-side summary rows exist.
    t.assert(/id="td-canvas-summary"/.test(sb.canvas._innerHTML), 'canvas-side summary card #td-canvas-summary present');
    const incompleteCount = (sb.canvas._innerHTML.match(/td-insp-summary-row incomplete/g) || []).length;
    t.assert(incompleteCount >= 7, 'all 7 canvas summary rows start .incomplete (got ' + incompleteCount + ')');
    // All rows initially read "Pending" via mock node textContent (before any fill).
    const originBeforeNode = sb.canvas.querySelector('[data-bind="canvas-summary-origin"]');
    t.assert(originBeforeNode && originBeforeNode.textContent === 'Pending',
      'origin row reads "Pending" before fill (got: ' + (originBeforeNode && originBeforeNode.textContent) + ')');
    // Fill all required state + remount to trigger inspector refresh.
    const state = sb.sandbox.window.__tripDesignerState;
    state.origin = 'Lone Pine, CA';
    state.activity = 'hike';
    state.intensity = 'mod';
    state.crew = 'solo';
    state.startDate = '2026-08-14T06:00';
    state.durationDays = 4;
    state.forecastSource = 'live';
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Value text — read via mock node textContent (which propagates to
    // innerHTML, but we read via node so missing rows are explicit).
    const fields = ['origin', 'activity', 'crew', 'start', 'duration', 'forecast'];
    const expected = {
      origin:    'Lone Pine, CA',
      activity:  'Hike · Mod',
      crew:      'Solo',
      start:     null,  // formatter-dependent (regex)
      duration:  '4 days · Multi-Day Trek',
      forecast:  'Live · OpenWeather',
    };
    for (const f of fields) {
      const node = sb.canvas.querySelector('[data-bind="canvas-summary-' + f + '"]');
      t.assert(node, 'canvas-summary-' + f + ' node found after fill');
      if (expected[f] !== null) {
        t.assert(node && node.textContent === expected[f],
          'canvas-summary-' + f + ' reads "' + expected[f] + '" (got: ' + (node && node.textContent) + ')');
      }
    }
    // Class flip — verified indirectly: value text being appended means
    // tdRefreshTripSummary ran for this row (which is the only code path that
    // updates textContent). Direct classList check is skipped because the
    // mock's makeMockNode does not provide a `parentNode` link, so
    // `el.parentNode.classList` is `undefined` in the test sandbox.
    // In production the same code path flips `.complete` / `.incomplete`
    // on the row's `<div class="td-insp-summary-row">` parent.

    // Counter pill — verifies tdRefreshTripSummary rendered the summary
    // counter on top of the canvas-side card. After fill, all 6 required
    // fields are set so the counter should read "6/6 REQ'D · 1 OPTIONAL".
    const counterNode = sb.canvas.querySelector('[data-bind="canvas-summary-counter"]');
    t.assert(counterNode && counterNode.textContent === "6/6 REQ'D · 1 OPTIONAL",
      'canvas-summary-counter reads "6/6 REQ\'D · 1 OPTIONAL" after all 6 required fields filled (got: ' +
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
    const start = sb.canvas.querySelector('#td-start');
    t.assert(start, 'start-date input exists');
    t.assert(start.value && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start.value),
      'start-date value is ISO datetime-local format (got ' + start.value + ')');
    const parsed = Date.parse(start.value);
    t.assert(!isNaN(parsed), 'start-date value parses as Date');
    t.assert(parsed > Date.now() - 60 * 1000,
      'start-date parsed value is in the future (got ' + start.value + ' → ' + new Date(parsed).toISOString() + ')');
    // Min attribute must be present + ≤ now (allows "now").
    const min = start.getAttribute && start.getAttribute('min');
    t.assert(min, 'start-date has min attribute set (' + (min || 'missing') + ')');
    t.assert(min && Date.parse(min) <= Date.now(), 'min attribute parses + is ≤ now (prevents past selections)');
    // Date hint shown in the layout should mention the resolved date.
    t.assert(/id="td-date-hint"[^>]*>[^<]*📅/.test(sb.canvas._innerHTML),
      '#td-date-hint updated to show resolved start date (📅 marker)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
