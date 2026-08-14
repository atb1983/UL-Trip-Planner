'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load the REAL _shared-panel.mjs into a sandbox window and return the
// sandbox window (window._sharedPanel + window.globalRightInspector).
// The file is a GAS-style <script>-wrapped include, so strip the HTML
// wrapper before evaluating.
function loadSharedPanel() {
  const src = fs.readFileSync(path.join(__dirname, '_shared-panel.mjs'), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?script>/g, '');
  const document = {
    createElement: () => ({ classList: { add() {}, remove() {} }, setAttribute() {}, addEventListener() {} }),
    addEventListener: () => {},
    querySelector: () => null,
    head: { appendChild: () => {} },
  };
  const localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const window = { document, localStorage, navigator: {} };
  const sandbox = {
    window, document, navigator: {}, localStorage,
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return window;
}

const win = loadSharedPanel();
const S = win._sharedPanel;

// ─── buildTripDetailHtml: single source of truth for trip details ─────
// Renders ONLY the fields present on the trip object — no dummy data, no
// hardcoded "Thru-hike completed..." filler, no fake 12-hour duration.

{
  const fullTrip = {
    name: 'North Peak Ascent',
    activity: 'hiking',
    locationName: 'Banff National Park',
    km: 12.5,
    elevationGain: 620,
    durationHrs: 5.5,
    baseWeight: 6.2,
    crew: ['Ana', 'Bea'],
    notes: 'Clear ridge line. Started at 6am.',
    endTs: 1754000000000,
  };
  const html = S.buildTripDetailHtml(fullTrip);
  assert.ok(html && html.length > 0, 'buildTripDetailHtml returns HTML for a real trip');
  assert.ok(html.includes('North Peak Ascent'), 'trip name renders');
  assert.ok(html.includes('13 km'), 'distance renders (rounded 12.5)');
  assert.ok(html.includes('620 m'), 'elevation renders');
  assert.ok(html.includes('6 hrs'), 'duration renders (rounded 5.5)');
  assert.ok(html.includes('6.2 kg'), 'base weight renders');
  assert.ok(html.includes('Ana, Bea'), 'crew list renders');
  assert.ok(html.includes('Clear ridge line'), 'real notes render');
  assert.ok(html.includes('Banff National Park'), 'location renders');
  assert.ok(!html.includes('Thru-hike completed with dialed ultralight gear system'),
    'NO hardcoded dummy notes text');
  assert.ok(!html.includes('|| 12'), 'no fabricated fallback duration');
}

{
  const sparseTrip = { name: 'Quick Loop', km: 8 };
  const html = S.buildTripDetailHtml(sparseTrip);
  assert.ok(html.includes('Quick Loop'), 'sparse trip renders its name');
  assert.ok(html.includes('8 km'), 'sparse trip renders its single stat');
  assert.ok(!html.includes('Elevation Gain') && !html.includes('Duration') && !html.includes('Base Weight'),
    'absent stats are omitted, not zero-filled');
  assert.ok(!html.includes('thru-hike') && !html.includes('Thru-hike'), 'no filler notes for sparse trips');
  assert.ok(!html.includes('12 hours'), 'no fake duration');
  assert.ok(!html.includes('0 km'), 'distance is not zero-filled when absent');
}

assert.strictEqual(S.buildTripDetailHtml(null), '', 'missing trip → empty string');
assert.strictEqual(S.buildTripDetailHtml(undefined), '', 'undefined trip → empty string');
assert.strictEqual(S.buildTripDetailHtml('not a trip'), '', 'non-object trip → empty string');

// ─── openTripDetail: routes through globalRightInspector.openSubPanel ──
{
  const captured = {};
  const fakeBtn = { addEventListener(type, fn) { this._fn = fn; } };
  const fakeOverlay = {
    querySelector(sel) { return sel === '.trip-detail-share' ? fakeBtn : null; },
  };
  const inspector = {
    openSubPanel(panelId, opts) { captured.panelId = panelId; captured.opts = opts; return fakeOverlay; },
  };
  win.globalRightInspector = inspector;
  S.openTripDetail({ name: 'Lake Loop', locationName: 'Lakes', km: 6 });
  assert.strictEqual(captured.panelId, 'trip-detail', 'opens the trip-detail subpanel id');
  assert.strictEqual(captured.opts.title, 'Lake Loop', 'subpanel title is the trip name');
  assert.ok(captured.opts.props.html.includes('Lake Loop'), 'subpanel body carries the shared trip-detail HTML');
  assert.ok(captured.opts.props.html.includes('trip-detail-share'), 'subpanel body includes the Share action');
  assert.strictEqual(typeof fakeBtn._fn, 'function', 'Share button gets a click handler');
}

console.log('Shared trip-detail builder tests passed');
