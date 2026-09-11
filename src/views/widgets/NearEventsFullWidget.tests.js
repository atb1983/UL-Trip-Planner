/**
 * NearEventsFullWidget.tests.js — celestial-outlook button coverage.
 *
 * The full panel must render an "Open Celestial Outlook" button that opens
 * the FULL Celestial widget view via globalOpenWidgetFullPanel('Celestial')
 * (then promotes the rail sheet to fullscreen). It deliberately does NOT call
 * globalShowPanel('celestial') — that would open the condensed Celestial
 * Outlook rail panel instead of this full view.
 * It also covers the dedupe (no duplicated day labels), the unified row
 * contract (one when line, visibility only where it applies), and the
 * per-event calendar / reminder actions.
 *
 * Run: node src/views/widgets/NearEventsFullWidget.tests.js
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
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const source = fs.readFileSync(path.join(__dirname, 'NearEventsFullWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// The mount wires #nef-open-celestial synchronously (before the async
// weather/astro promises resolve), so the listener is captured on the mock.
function buildSlot() {
  const listeners = {};
  const listEl = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) { this._innerHTML = String(value); },
    querySelector() { return null; },
    scrollIntoView() {}
  };
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) { this._innerHTML = String(value); },
    querySelector(selector) {
      if (selector === '#nef-list') return listEl;
      if (selector === '#nef-obs' || selector === '#nef-obs-list') {
        return { style: { display: '' }, innerHTML: '', set innerHTML(v) {}, querySelectorAll() { return []; } };
      }
      if (selector === '#nef-open-celestial' && this._innerHTML.indexOf('id="nef-open-celestial"') !== -1) {
        return {
          addEventListener(type, fn) {
            listeners[type] = fn;
          }
        };
      }
      return null;
    },
    __listeners: listeners,
    __listEl: listEl
  };
  return slot;
}

function runModule(winGlobals) {
  const context = Object.assign({
    console,
    Date,
    Math,
    JSON,
    Array,
    String,
    Number,
    Object,
    RegExp,
    Promise,
    setTimeout,
    clearTimeout,
    WEATHER_HAZARD_CARD_CSS: '',
    wireWeatherHazardCards: function () {},
    hazardRemindersAvailable: function () { return false; }
  }, winGlobals || {});
  context.window = context; // module reads window.* guarded
  vm.createContext(context);
  vm.runInContext(stripEsm(source), context, { filename: 'NearEventsFullWidget.mjs' });
  return context;
}

(async () => {
  const tester = new SimpleTester();

  await tester.group('mount renders the Open Celestial Outlook button', (t) => {
    const ctx = runModule({ globalOpenWidgetFullPanel() {} });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    t.assert(slot._innerHTML.indexOf('nef-open-celestial') !== -1, 'button id present in markup');
    t.assert(slot._innerHTML.indexOf('Open Celestial Outlook') !== -1, 'button label present (EN fallback)');
  });

  await tester.group('button click opens the full Celestial widget panel', (t) => {
    let opened = null;
    let legacyRoute = null;
    const ctx = runModule({
      globalOpenWidgetFullPanel(name) { opened = name; },
      globalShowPanel(name) { legacyRoute = name; }
    });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    const clickFn = slot.__listeners.click;
    t.assert(typeof clickFn === 'function', 'click listener wired');
    clickFn({});
    t.assert(opened === 'Celestial', 'globalOpenWidgetFullPanel("Celestial") invoked (full panel view)');
    t.assert(legacyRoute === null, 'globalShowPanel is NOT used (it opens the condensed rail panel)');
  });

  await tester.group('button click falls back to the WidgetRegistry full panel without globalShowPanel', (t) => {
    let opened = null;
    const ctx = runModule({ globalOpenWidgetFullPanel(name) { opened = name; } });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    const clickFn = slot.__listeners.click;
    t.assert(typeof clickFn === 'function', 'click listener wired');
    clickFn({});
    t.assert(opened === 'Celestial',
      'globalOpenWidgetFullPanel("Celestial") used as the fallback route (got ' + opened + ')');
  });

  await tester.group('selected event is highlighted in the list (tap-through contract)', (t) => {
    const ctx = runModule({
      globalOpenWidgetFullPanel() {},
      API: { rpc() { return Promise.resolve({}); } },
      cachedRpc(method) {
        if (method === 'getCurrentWeather') {
          return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
        }
        return Promise.resolve({ events: [] });
      }
    });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, { selected: 'Sunrise' });
    return new Promise((resolve) => setTimeout(() => {
      const html = slot.__listEl._innerHTML;
      t.assert(html.indexOf('data-nef-row="Sunrise"') !== -1, 'Sunrise row rendered with data-nef-row key');
      const sunriseIdx = html.indexOf('data-nef-row="Sunrise"');
      const sunsetIdx = html.indexOf('data-nef-row="Sunset"');
      const sunriseSeg = html.slice(sunriseIdx, sunriseIdx + 400);
      const sunsetSeg = html.slice(sunsetIdx, sunsetIdx + 400);
      t.assert(sunriseSeg.indexOf('rgba(6,182,212,0.14)') !== -1, 'selected Sunrise row uses the accent highlight background');
      t.assert(sunriseSeg.indexOf('var(--accent,#06b6d4)') !== -1, 'selected Sunrise row uses the accent border');
      t.assert(sunsetSeg.indexOf('rgba(255,255,255,0.03)') !== -1, 'non-selected Sunset row keeps the plain background');
      t.assert(sunsetSeg.indexOf('rgba(6,182,212,0.14)') === -1, 'non-selected Sunset row has no highlight background');
      resolve();
    }, 5));
  });

  await tester.group('no selection renders no highlighted row', (t) => {
    const ctx = runModule({
      API: { rpc() { return Promise.resolve({}); } },
      cachedRpc(method) {
        if (method === 'getCurrentWeather') {
          return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
        }
        return Promise.resolve({ events: [] });
      }
    });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    return new Promise((resolve) => setTimeout(() => {
      const html = slot.__listEl._innerHTML;
      t.assert(html.indexOf('rgba(6,182,212,0.14)') === -1, 'no row carries the highlight background when nothing is selected');
      t.assert(html.indexOf('data-nef-row="Sunrise"') !== -1, 'rows still render with their data-nef-row keys');
      resolve();
    }, 5));
  });

  await tester.group('event rows dedupe the day label and carry calendar/reminder actions', (t) => {
    const ctx = runModule({
      API: { rpc() { return Promise.resolve({}); } },
      cachedRpc(method) {
        if (method === 'getCurrentWeather') {
          return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
        }
        return Promise.resolve({ events: [] });
      },
      hazardRemindersAvailable: function () { return true; }
    });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    return new Promise((resolve) => setTimeout(() => {
      const html = slot.__listEl._innerHTML;
      // Sunrise keeps its descriptive line (it carries best-light info)…
      t.assert(html.indexOf('Morning sun rises') !== -1, 'sun rows keep their informative desc');
      // …but a bare day label is never duplicated next to the day badge.
      t.assert(!/In \d+ day/.test(html), 'no duplicated "In N days" day label under a row');
      t.assert(html.indexOf('data-fcf-haz-cal="1"') !== -1, 'each row renders an Add to calendar button');
      t.assert(html.indexOf('data-fcf-haz-remind="1"') !== -1, 'each row renders a Remind me button');
      t.assert(html.indexOf('data-nef-idx=') !== -1, 'rows carry a stable data-nef-idx for action binding');
      resolve();
    }, 5));
  });

  await tester.group('rows are unified: one when line, visibility only where it applies', (t) => {
    const ctx = runModule({
      API: { rpc() { return Promise.resolve({}); } },
      cachedRpc(method) {
        if (method === 'getCurrentWeather') {
          return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
        }
        // Future date — the widget drops astro events older than today.
        return Promise.resolve({ events: [{ name: 'Perseid Meteor Shower', type: 'meteor', date: new Date(Date.now() + 3 * 86400000).toISOString(), zhr: 100 }] });
      },
      AstroEventsService: {
        getEnrichedSkyData() {
          return { moon: { altitude: 30, illumination: 10 }, conditions: { cloudCoverPct: 5, humidityPct: 40, bortleClass: 3 } };
        }
      },
      ObservationMath: {
        computeVisibilityScore() { return { score: 90, band: 'excellent' }; }
      }
    });
    const slot = buildSlot();
    ctx.mountNearEventsFull(slot, {});
    return new Promise((resolve) => setTimeout(() => {
      const html = slot.__listEl._innerHTML;

      // Every row carries the date through the same unified when line.
      t.assert(html.indexOf('📅 ') !== -1, 'rows render the unified when line');

      // Sun row: clock time sits INSIDE the when line (it used to sit beside
      // the title while other rows' dates rendered below).
      const sunriseIdx = html.indexOf('data-nef-row="Sunrise"');
      t.assert(sunriseIdx !== -1, 'Sunrise row rendered');
      const sunriseSeg = html.slice(sunriseIdx, html.indexOf('</button>', sunriseIdx));
      const whenIdx = sunriseSeg.indexOf('📅 ');
      t.assert(whenIdx !== -1, 'Sunrise row has a when line');
      const whenSeg = sunriseSeg.slice(whenIdx, sunriseSeg.indexOf('</div>', whenIdx));
      t.assert(/\d{1,2}:\d{2}\s?(AM|PM)/.test(whenSeg), 'Sunrise date + clock time share the when line');
      t.assert(sunriseSeg.indexOf('>Visibility<') === -1, 'Sunrise row has no visibility bar (not applicable)');

      // Observing target: same when line, plus the visibility bar.
      const meteorIdx = html.indexOf('data-nef-row="Perseid Meteor Shower"');
      t.assert(meteorIdx !== -1, 'meteor row rendered');
      const meteorSeg = html.slice(meteorIdx, html.indexOf('</button>', meteorIdx));
      t.assert(meteorSeg.indexOf('📅 ') !== -1, 'meteor row uses the same when line');
      t.assert(meteorSeg.indexOf('>Visibility<') !== -1, 'meteor row shows the visibility bar (applicable)');
      resolve();
    }, 15));
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
})();