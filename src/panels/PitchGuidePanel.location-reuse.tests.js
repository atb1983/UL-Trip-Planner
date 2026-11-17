/**
 * PitchGuidePanel.location-reuse.tests.js — the Pitch Guide's forecast for a
 * picked trip location.
 *
 * Own file on purpose: PitchGuidePanel.tests.js currently aborts before its
 * final block on a PRE-EXISTING shelter-kit assertion (measured on HEAD), so a
 * regression appended there would never run. This pins the 2026-11-17 report:
 * a stop close enough to another trip place reuses that place's forecast (the
 * trip fetches per weather cluster), so the guide must FIND it instead of
 * calling the location unforecastable.
 *
 * Run: node src/panels/PitchGuidePanel.location-reuse.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const panelSrc = fs.readFileSync(path.join(__dirname, 'PitchGuidePanel.mjs'), 'utf8');

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

function buildSandbox() {
  const store = { td_pitch_guide_prefs: JSON.stringify({ trip: '2026-08-22T12:00|Malagon|2' }) };
  const svc = {
    getWeatherData: function (loc) {
      // The stop has no payload under its own label — same 50 km weather cell.
      if (String(loc).indexOf('Finca') !== -1) return null;
      return {
        current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
        days: [
          { current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 }, sunrise: '06:00', sunset: '20:00' },
          { current: { wind: 12, windDeg: 210, gust: 16, temp: 8, rain: 5 }, sunrise: '06:01', sunset: '19:59' }
        ]
      };
    }
  };
  const sb = {
    window: {
      atReadTripDraft: function () {
        return {
          origin: 'Malagon', originName: 'Malagon',
          startDate: '2026-08-22T12:00', durationDays: 2,
          destinations: [{ name: 'Finca La Estrella', lat: 39.19, lon: -3.94 }]
        };
      },
      atWxService: function () { return svc; },
      RouteUiHelpers: {
        orderedTripPoints: function () {
          return [
            { name: 'Malagon', lat: 39.14, lon: -3.90 },
            { name: 'Finca La Estrella', lat: 39.19, lon: -3.94 }
          ];
        }
      },
      // The 50 km RADIUS is owned by the cluster seam (its own tests pin it).
      // This answer says the two places are one cell, so the panel's USE of
      // that seam is what this file measures.
      tdTripEnvelopeClusters: function (samples) { return [samples]; },
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console,
    document: {},
    Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return { sb: sb, store: store };
}

function mountWithPicker() {
  let onChange = null;
  const select = {
    value: '',
    addEventListener: function (type, fn) { if (type === 'change') onChange = fn; },
    setAttribute: function () {},
    getAttribute: function () { return ''; }
  };
  const slot = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; },
    querySelector: function (q) { return q === '#pgLocationSelect' ? select : null; },
    querySelectorAll: function () { return []; }
  };
  return {
    slot: slot,
    change: function (val) { if (onChange) onChange({ target: { value: val } }); }
  };
}

// A) The reported case: the pick's own payload is empty, but a trip place in
//    the SAME reuse cluster holds a live reading.
const built = buildSandbox();
const dom = mountWithPicker();
built.sb.window.PitchGuidePanel.mount(dom.slot);
assert.ok(dom.slot.innerHTML.indexOf('pg-day-card') !== -1,
  'precondition: the start point renders the guide');

dom.change('Finca La Estrella');
const html = dom.slot.innerHTML;
assert.ok(html.indexOf('pg-day-card') !== -1 && html.indexOf('Live pitch conditions unavailable') === -1,
  'a pick covered by a nearby trip place still renders the guide');
assert.ok(html.indexOf('value="Finca La Estrella" selected') !== -1,
  'and the pick stays — it IS forecastable by its cluster');
assert.ok(/pg-location-notice[\s\S]*Malagon/.test(html) && /50 km/.test(html),
  'the notice names the nearby place that supplied the reading (got: '
  + ((html.match(/pg-location-notice[\s\S]{0,160}/) || ['(none)'])[0]) + ')');

// B) No covered reading anywhere keeps the peer fix's honest fallback: the
//    previous guide stays, the selection reverts, and the notice says why.
const noCell = buildSandbox();
noCell.sb.window.tdTripEnvelopeClusters = function () { return [[], []]; };
const dom2 = mountWithPicker();
noCell.sb.window.PitchGuidePanel.mount(dom2.slot);
dom2.change('Finca La Estrella');
const noCellHtml = dom2.slot.innerHTML;
assert.ok(noCellHtml.indexOf('pg-location-notice') !== -1 && /No live forecast/.test(noCellHtml),
  'a pick with no covered reading still gets the honest no-forecast notice (got: '
  + ((noCellHtml.match(/pg-location-notice[\s\S]{0,160}/) || ['(none)'])[0]) + ')');
assert.ok(noCellHtml.indexOf('value="Malagon" selected') !== -1,
  'and the selection goes back to the place the shown forecast belongs to');

console.log('PitchGuidePanel.location-reuse.tests.js: All tests passed successfully.');
