/**
 * mapLeaflet.tests.js — shared read-only multi-location map helper.
 * Run with: node src/components/mapLeaflet.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Tester {
  constructor() { this.passed = 0; this.failed = 0; }
  assert(condition, message) {
    if (condition) this.passed++;
    else { this.failed++; console.log('  ✗ ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    return this.failed === 0;
  }
}

function loadMapLeaflet(inspector) {
  const document = {
    head: { appendChild() {} },
    body: { contains: () => true, appendChild() {}, removeChild() {} },
    getElementById: () => null,
    createElement: () => ({ appendChild() {}, setAttribute() {} })
  };
  const window = {
    globalRightInspector: inspector,
    localStorage: { getItem: () => null, setItem() {} },
    console: { log() {}, warn() {}, error() {} }
  };
  const sandbox = { window, document, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'mapLeaflet.js'), 'utf8'), sandbox);
  return window.mapLeaflet;
}

function run() {
  const t = new Tester();
  const calls = [];
  const mapLeaflet = loadMapLeaflet({
    mountPanel(panelId, props, options) {
      calls.push({ panelId, props, options });
      return true;
    }
  });

  t.assert(mapLeaflet && typeof mapLeaflet.openReadOnlyLocationsMap === 'function',
    'exports openReadOnlyLocationsMap');

  const opened = mapLeaflet.openReadOnlyLocationsMap([
    { lat: 40, lon: -3, name: 'Home Point' },
    { lat: '40.1', lon: '-3.1', name: 'String Point' },
    { lat: 100, lon: -3, name: 'Invalid Latitude' },
    { lat: 40, lon: 'bad', name: 'Invalid Longitude' }
  ]);
  t.assert(opened === true, 'opens through the canonical Inspector');
  t.assert(calls.length === 1, 'mounts exactly once');
  t.assert(calls[0].panelId === 'map', 'mounts the MapPanel');
  t.assert(calls[0].props.readOnly === true, 'forces read-only mode');
  t.assert(calls[0].props.waypoints.length === 2, 'filters invalid points and keeps valid points');
  t.assert(calls[0].props.waypoints[1].lat === 40.1, 'normalizes numeric string coordinates');
  t.assert(calls[0].props.options === undefined, 'does not leak helper-only options into props');
  t.assert(calls[0].options.push === true, 'defaults to Inspector push navigation');

  const invalidCenter = mapLeaflet.openReadOnlyLocationsMap(
    [{ lat: 41, lon: -4, name: 'Valid Point' }],
    { lat: 999, lon: 999, name: 'Invalid Center' }
  );
  t.assert(invalidCenter === true, 'keeps opening with a valid point and invalid center override');
  t.assert(calls[1].props.lat === 41 && calls[1].props.lon === -4,
    'ignores an out-of-range center override');

  const unavailable = loadMapLeaflet(null).openReadOnlyLocationsMap([{ lat: 40, lon: -3 }]);
  t.assert(unavailable === false, 'fails safely when Inspector navigation is unavailable');

  // ── Firefox deprecation-warning suppression ─────────────────────────
  // Regression: the shim must REPLACE the deprecated native accessors even
  // when they already exist on MouseEvent.prototype (Firefox) — the old
  // `!('prop' in ...)` guard skipped exactly that case, so Leaflet's reads
  // kept logging "MouseEvent.mozPressure is deprecated" to the console.
  let nativeReads = 0;
  function MouseEventStub() {}
  Object.defineProperty(MouseEventStub.prototype, 'mozPressure', {
    get() { nativeReads++; return 0.5; }, configurable: true
  });
  Object.defineProperty(MouseEventStub.prototype, 'mozInputSource', {
    get() { nativeReads++; return 1; }, configurable: true
  });
  const sbWin = { console: { log() {}, warn() {}, error() {} } };
  const sb = { window: sbWin, document: { head: { appendChild() {} } }, console, MouseEvent: MouseEventStub };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'mapLeaflet.js'), 'utf8'), sb);

  t.assert(MouseEventStub.prototype.mozPressure === 0,
    'existing mozPressure accessor is replaced with the silent 0 getter');
  t.assert(MouseEventStub.prototype.mozInputSource === 0,
    'existing mozInputSource accessor is replaced with the silent 0 getter');
  t.assert(nativeReads === 0,
    'the deprecated native getters are never invoked (no console warnings)');

  const mjsSrc = fs.readFileSync(path.join(__dirname, 'mapLeaflet.js'), 'utf8');
  t.assert(!/\'mozPressure\' in MouseEvent\.prototype/.test(mjsSrc)
    && /\['mozPressure', 'mozInputSource'\]\.forEach/.test(mjsSrc),
    'shim overrides both accessors unconditionally (no existence guard)');

  if (!t.report()) process.exit(1);
}

run();
