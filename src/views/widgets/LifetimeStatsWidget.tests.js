/**
 * LifetimeStatsWidget.tests.js — P2.2 PR-N — tests for the dashboard
 * Lifetime Stats widget (4 stat rows: distance, elevation, longest, weight).
 *
 * Coverage (5 groups):
 *   1. Source check — ESM exports plus window compatibility bridge.
 *   2. Mount with stats data populates the 4 stat rows.
 *   3. Mount with no data (defensive fallback) shows zeros + default level.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/LifetimeStatsWidget.tests.js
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

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'LifetimeStatsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-stats',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _classNameByFingerprint: {},
    _attrsByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._classNameByFingerprint = {}; this._attrsByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set className(v) { self._classNameByFingerprint[fp] = String(v); },
        get className() { return self._classNameByFingerprint[fp] || ''; },
        style: { setProperty() {} },
        setAttribute(k, v) { self._attrsByFingerprint[fp + ':' + k] = String(v); },
        // An EMPTY attribute value is a real value (hidden=""), not "absent".
        getAttribute(k) {
          var key = fp + ':' + k;
          return Object.prototype.hasOwnProperty.call(self._attrsByFingerprint, key)
            ? self._attrsByFingerprint[key] : null;
        },
        removeAttribute(k) { delete self._attrsByFingerprint[fp + ':' + k]; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const userStatsRepo = (opts.overrides && opts.overrides.userStatsRepo) || null;

  const ls = (opts.overrides && opts.overrides.localStorage) ||
    { getItem() { return null; }, setItem() {}, removeItem() {} };
  const win = {
    localStorage: ls,
    BaseWidget: {
      header(emoji, title, meta, opts) {
        const key = opts && opts.i18nKey;
        const entry = key && i18n[key];
        const displayTitle = entry ? (entry[locale] || entry.en || title) : title;
        return '<div class="w-h" id="' + ((opts && opts.titleId) || '') + '"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + displayTitle + '</span>' + (meta || '') + '</div>';
      },
      container(body, extraClass, opts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '"' +
          (opts && opts.labelledBy ? ' aria-labelledby="' + opts.labelledBy + '"' : '') + '>' + body + '</div>';
      },
    },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    UserStatsRepository: userStatsRepo || null,
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'widget.title.lifetimeTelemetry':       { en: 'Lifetime Telemetry',             es: 'Telemetría de por vida' },
    'dashboard.widget.stats.title':          { en: 'Lifetime Stats',                 es: 'Estadísticas de por vida' },
    'dashboard.widget.stats.distance':       { en: 'Total distance',                  es: 'Distancia total' },
    'dashboard.widget.stats.elevation':      { en: 'Total elevation',                 es: 'Elevación total' },
    'dashboard.widget.stats.longest':        { en: 'Longest trip',                    es: 'Viaje más largo' },
    'dashboard.widget.stats.weight':         { en: 'Avg base weight',                 es: 'Peso base prom' },
    'dashboard.widget.stats.unit.km':        { en: 'km',                              es: 'km' },
    'dashboard.widget.stats.unit.m':         { en: 'm',                               es: 'm' },
    'dashboard.widget.stats.level':           { en: 'level',                            es: 'nivel' },
    'dashboard.widget.stats.pulseKicker':     { en: 'Lifetime expedition pulse',        es: 'Pulso de expediciones' },
    'dashboard.widget.stats.pulseSub':       { en: 'Keep moving — every trip adds to your trail record.', es: 'Sigue avanzando: cada viaje se suma a tu historial.' },
    'dashboard.widget.stats.unit.kmLogged':  { en: 'km logged',                         es: 'km registrados' },
    'dashboard.widget.stats.keyStats':       { en: 'Key stats',                          es: 'Datos clave' },
    'dashboard.widget.stats.trend.increase': { en: 'Increase {value}',                   es: 'Aumento {value}' },
    'dashboard.widget.stats.trend.decrease': { en: 'Decrease {value}',                  es: 'Disminución {value}' },
    'dashboard.widget.stats.trend.noChange': { en: 'No change',                         es: 'Sin cambios' },
    'dashboard.widget.stats.unit.kg':        { en: 'kg',                              es: 'kg' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('LifetimeStatsWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'LifetimeStatsWidget.mjs has NO `import ...;` statements');
    t.assert(/^export\s+\{[^}]*mountLifetimeStatsWidget/m.test(mjsSrc),
      'LifetimeStatsWidget.mjs exposes named ESM widget exports');
    t.assert(/window\.mountLifetimeStatsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountLifetimeStatsWidget');
    t.assert(/window\.unmountLifetimeStatsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountLifetimeStatsWidget');
    t.assert(/window\.refreshLifetimeStatsWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshLifetimeStatsWidget');
  });

  await tester.group('mount with stats data populates the 4 stat rows', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, {
      data: {
        totalDistance: 287,
        totalElevation: 18420,
        longestTrip: 85,
        avgBaseWeight: 5.8,
        level: 'Pathfinder',
        trendDistance: 12,
        trendElevation: 8,
        trendLongest: 5,
        trendWeight: -0.4,
      },
    });
    t.assert(slot._innerHTML.includes('lifetime-stats-widget'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('Lifetime Telemetry'),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('ls-ring'),
      'visual level ring rendered');
    // The old decorative pulse bars had hard-coded heights, so they read as a
    // chart of data the widget never had (user request: no placeholders).
    t.assert(!slot._innerHTML.includes('ls-pulse-bar'),
      'no hard-coded pulse bars');
    t.assert(slot._innerHTML.includes('ls-metrics'),
      'visual metric grid rendered');
    // The hero headline already prints total distance; the Key stats grid used
    // to repeat it as a fourth tile (user request: do not duplicate data).
    t.assert(slot._innerHTML.indexOf('dashboard.widget.stats.distance') === -1,
      'Total distance is not repeated inside Key stats');
    t.assert(slot._innerHTML.includes('@keyframes lsRingDraw'),
      'ring draw animation is defined');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-mini-dist"]').textContent === '287',
      'the mini preview shows the same totalDistance as the hero');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-elev"]').textContent === '18,420',
      'totalElevation rendered as 18,420 (locale-aware thousand separator)');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-long"]').textContent === '85',
      'longestTrip rendered as 85');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-bw"]').textContent === '5.8',
      'avgBaseWeight rendered as 5.8');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-ring-level"]').textContent === 'Pathfinder',
      'the ring names the level (one copy, no header chip)');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-hero-dist"]').textContent === '287',
      'the visible hero headline is populated (it no longer shares the hidden mini bind)');
    t.assert(slot._innerHTML.indexOf('data-bind="lifetime-stats-level"') === -1,
      'no header level chip duplicating the ring');
    // Trend indicators — populated data: +8% / +5% / −0.4kg with correct
    // .up / .down classes. Typographic minus (U+2212) for negatives. There is
    // no distance trend: that tile was the duplicate the hero already covers.
    var trendElevEl = slot.querySelector('[data-bind="lifetime-stats-trend-elev"]');
    t.assert(trendElevEl, 'trendElevation pill exists in slot');
    t.assert(trendElevEl && trendElevEl.textContent === '+8%',
      'trendElevation text is +8%');
    t.assert(trendElevEl && trendElevEl.className.indexOf('up') !== -1,
      'trendElevation has .up class');
    var trendLongEl = slot.querySelector('[data-bind="lifetime-stats-trend-long"]');
    t.assert(trendLongEl, 'trendLongest pill exists in slot');
    t.assert(trendLongEl && trendLongEl.textContent === '+5%',
      'trendLongest text is +5%');
    t.assert(trendLongEl && trendLongEl.className.indexOf('up') !== -1,
      'trendLongest has .up class');
    var trendBwEl = slot.querySelector('[data-bind="lifetime-stats-trend-bw"]');
    t.assert(trendBwEl, 'trendWeight pill exists in slot');
    t.assert(trendBwEl && trendBwEl.textContent === '\u22120.4kg',
      'trendWeight rendered as typographic-minus 0.4kg');
    t.assert(trendBwEl && trendBwEl.className.indexOf('down') !== -1,
      'trendWeight has .down class');
    t.assert(trendBwEl && trendBwEl.getAttribute('aria-label') === 'Decrease −0.4kg',
      'trendWeight has a localized accessible decrease label');
  });

  await tester.group('no data: one honest empty state instead of placeholder zeros', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // No data prop + no UserStatsRepository on window → zero fallback
    sb.sandbox.window.mountLifetimeStatsWidget(slot);
    t.assert(slot.querySelector('[data-bind="lifetime-stats-empty"]')
      && slot.querySelector('[data-bind="lifetime-stats-empty"]').getAttribute('hidden') === null,
      'no data: the empty state is shown');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-ring-visual"]').getAttribute('hidden') === '',
      'no data: the level ring (and its made-up minimum arc) is hidden');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-hero-total"]').getAttribute('hidden') === '',
      'no data: the 0 km headline is hidden');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-hero-sub"]').getAttribute('hidden') === '',
      'no data: the keep-moving nudge is hidden');
    t.assert(slot.querySelector('[data-bind="ls-metrics-toggle"]').getAttribute('hidden') === '',
      'no data: the Key stats disclosure is hidden');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-mini-empty"]').getAttribute('hidden') === null,
      'no data: the mini preview states that there are no trips');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-mini-level"]').getAttribute('hidden') === '',
      'no data: the mini preview does not print a placeholder level');
    // Zero trends are hidden rather than labelled "No change" — with fewer than
    // two periods there is nothing to compare.
    ['elev', 'long', 'bw'].forEach(function (k) {
      var el = slot.querySelector('[data-bind="lifetime-stats-trend-' + k + '"]');
      t.assert(el, 'no data: trend pill trend-' + k + ' exists in slot');
      t.assert(el && el.getAttribute('hidden') === '',
        'no data: trend pill trend-' + k + ' is hidden');
      t.assert(el && el.getAttribute('aria-label') === null,
        'no data: trend pill trend-' + k + ' makes no placeholder claim');
    });
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, { locale: 'es', data: { totalDistance: 287, totalElevation: 18420, longestTrip: 85, avgBaseWeight: 5.8, level: 'Pathfinder' } });
    t.assert(slot._innerHTML.includes('Telemetría de por vida'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('km registrados'),
      'locale=es: the hero distance unit renders Spanish');
    t.assert(slot._innerHTML.includes('Telemetría de por vida'),
      'locale=es: telemetry title renders Spanish');
    t.assert(slot._innerHTML.indexOf('Lifetime Telemetry') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('compact visual motion has a reduced-motion escape hatch', (t) => {
    t.assert(/@media \(prefers-reduced-motion:reduce\)/.test(mjsSrc),
      'reduced-motion media query is present');
    t.assert(/\.ls-ring-fill,\.ls-metric\{animation:none!important\}/.test(mjsSrc),
      'reduced motion disables compact telemetry animations');
  });

  await tester.group('unmountLifetimeStatsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, { data: { totalDistance: 100, totalElevation: 5000, longestTrip: 20, avgBaseWeight: 4.5, level: 'Scout' } });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountLifetimeStatsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  // User request: the four metric tiles are a disclosure — collapsed by
  // default, remembered across mounts, and never a second way into the Stats
  // panel (the card's own click is the first).
  await tester.group('key stats disclosure: collapsed by default and persisted', (t) => {
    const store = {
      _raw: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._raw, k) ? this._raw[k] : null; },
      setItem(k, v) { this._raw[k] = String(v); },
      removeItem(k) { delete this._raw[k]; },
    };
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: store } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, {
      data: { totalDistance: 10, totalElevation: 100, longestTrip: 5, avgBaseWeight: 4 },
    });

    const btn = slot.querySelector('[data-bind="ls-metrics-toggle"]');
    const body = slot.querySelector('[data-bind="ls-metrics-body"]');
    t.assert(slot._innerHTML.indexOf('ls-metrics-toggle') !== -1
      && slot._innerHTML.indexOf('data-bind="ls-metrics-body" hidden') !== -1,
      'the Key stats disclosure renders with its grid collapsed');
    t.assert(btn && btn.getAttribute('aria-expanded') === 'false',
      'a first visit is collapsed (got "' + (btn && btn.getAttribute('aria-expanded')) + '")');
    // Static attributes live in the template string, not the mock's attribute
    // map (only values the widget WRITES at mount are recorded there).
    t.assert(slot._innerHTML.indexOf('aria-controls="ls-metrics-body"') !== -1,
      'the button names the panel it controls');
    t.assert(body && body.getAttribute('hidden') === '',
      'the metric grid starts hidden');

    // Only the disclosure is wired on this slot (the card-level handler needs
    // the .lifetime-stats-widget root, which the mock does not resolve).
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length === 1,
      'the disclosure is the slot\u2019s only click handler here (got ' + handlers.length + ')');
    let stopped = false;
    handlers[0]({ stopPropagation() { stopped = true; } });
    t.assert(stopped,
      'the press stops propagation so it does not also open the Stats panel');
    t.assert(btn.getAttribute('aria-expanded') === 'true',
      'the same press expands the grid');
    const bodyAfter = slot.querySelector('[data-bind="ls-metrics-body"]');
    t.assert(bodyAfter && bodyAfter.getAttribute('hidden') === null,
      'and the panel is no longer hidden');
    t.assert(store._raw.td_ls_metrics_open === '{"expanded":true}',
      'and the choice persists under td_ls_metrics_open (got ' + store._raw.td_ls_metrics_open + ')');

    const slot2 = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot2, { data: { totalDistance: 10 } });
    const btn2 = slot2.querySelector('[data-bind="ls-metrics-toggle"]');
    const body2 = slot2.querySelector('[data-bind="ls-metrics-body"]');
    t.assert(btn2 && btn2.getAttribute('aria-expanded') === 'true'
      && body2 && body2.getAttribute('hidden') === null,
      'a later mount restores the expanded choice');

    const slot3 = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot3, { data: { totalDistance: 10 }, locale: 'es' });
    t.assert(slot3._innerHTML.indexOf('Datos clave') !== -1,
      'the disclosure label is localized');
  });

  // User request: a tap on the card lands on the FULL details, not on the
  // sheet's condensed summary (which repeats what the card already said).
  await tester.group('tapping the card opens the FULL stats view', (t) => {
    t.assert(/window\.globalShowPanel\('stats'\)/.test(mjsSrc),
      'the card opens the Stats panel');
    t.assert(/classList\.add\('fullscreen'\)/.test(mjsSrc),
      'and promotes the sheet to its full view');
    t.assert(/setTimeout\(revealFull, 60\)/.test(mjsSrc) && /setTimeout\(revealFull, 400\)/.test(mjsSrc),
      'the promotion retries while the sheet mounts');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });