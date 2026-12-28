/**
 * TripHistoryWidget.tests.js — trip timeline widget behavior.
 *
 * Covers:
 *  - populated render lists trips and wires each .thw-item to the shared
 *    trip-detail right panel (window._sharedPanel.openTripDetail)
 *  - the "View all trips →" footer button is gone (per TODO: clicking a
 *    trip should open its details directly)
 *  - keyboard activation (Enter / Space) on a trip row
 */
'use strict';
const assert = require('assert');
const vm = require('vm');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function loadModule(window, code) {
  const sandbox = { window, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  // The ONE distance resolver (js/trip-distance.mjs), run in BEFORE the widget: it
  // reaches the seam through its frozen bridge rather than an import (PR-SEP-91).
  // Without it the widget answers its caller's fallback, so this suite measures
  // "every trip is 0 km" instead of the two disagreeing orders it exists to pin.
  // PR-SEP-15 / D26.
  vm.runInContext(stripEsm(require('fs').readFileSync(
    require('path').join(__dirname, '..', '..', '..', 'js', 'trip-distance.mjs'), 'utf8')),
    sandbox, { filename: 'trip-distance.mjs' });
  vm.runInContext(stripEsm(code), sandbox, { filename: 'TripHistoryWidget.mjs' });
  return sandbox;
}

function buildSandbox() {
  const opened = [];
  const subpanels = [];
  const fullPanels = [];
  const shownPanels = [];
  const sandboxWindow = {
    BaseWidget: {
      header: () => '<div class="w-head"></div>',
      container: (body, cls, opts) => {
        const attrs = (opts && opts.onclick) ? ' onclick="' + opts.onclick + '"' : '';
        return '<div class="widget ' + (cls || '') + '"' + attrs + '>' + body + '</div>';
      },
    },
    globalRightInspector: {
      openSubPanel: (panelId, opts) => { subpanels.push({ panelId, opts }); return true; },
    },
    // The card tap resolves through the ONE full-view seam, and the modal
    // route must stay untouched — see the card-tap contract below.
    globalOpenWidgetFullPanel: (name) => { fullPanels.push(name); return true; },
    globalShowPanel: (panelId) => { shownPanels.push(panelId); return true; },
    _sharedPanel: {
      openTripDetail: (trip) => { opened.push(trip); return { querySelector: () => null }; },
    },
    localStorage: {
      _data: {},
      getItem(k) { return this._data[k] || null; },
      setItem(k, v) { this._data[k] = String(v); },
    },
    navigator: { language: 'en' },
    i18nDict: {},
    addEventListener() {},
    opened,
    subpanels,
    fullPanels,
    shownPanels,
  };
  return sandboxWindow;
}

const MODULE = require('fs').readFileSync(require('path').join(__dirname, 'TripHistoryWidget.mjs'), 'utf8');

function mkSlot() {
  const el = {
    innerHTML: '',
    _listeners: {},
    _itemEls: [],
    _itemsScanned: false,
    // The card root the widget binds its full-view tap to. Mocked as a real
    // element so the contract below is about the WIRING, not about a string.
    _root: { _listeners: {}, addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); } },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    querySelectorAll(sel) {
      if (sel === '.thw-item') {
        if (!this._itemsScanned) {
          this._itemsScanned = true;
          const re = /class="thw-item"/g;
          let m;
          while ((m = re.exec(this.innerHTML)) !== null) {
            this._itemEls.push({
              _idx: this._itemEls.length,
              setAttribute() {},
              addEventListener(type, fn) {
                if (type === 'click') this._click = fn;
                if (type === 'keydown') this._keydown = fn;
              },
            });
          }
        }
        return this._itemEls;
      }
      return [];
    },
    querySelector(sel) {
      if (sel === '.trip-history-widget') return this._root;
      return null;
    },
  };
  return el;
}

// ─── populated render: items wired + footer removed ───────────────────
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  const trips = [
    { name: 'Alpine Traverse', activity: 'hike', locationName: 'Alpine Traverse', distance: 12, elevation: 900, completedAt: Date.now() - 86400000 },
    { name: 'Coastal Run', activity: 'run', locationName: 'Big Sur Coast', distance: 8, elevationGain: 300, durationHrs: 2, baseWeight: 3.4, completedAt: Date.now() - 5 * 86400000 },
  ];
  s.window.mountTripHistoryWidget(slot, { items: trips });
  assert.ok(slot.innerHTML.includes('Alpine Traverse'), 'renders trip name');
  assert.ok(slot.innerHTML.includes('Coastal Run'), 'renders second trip');
  // location must appear separately (not override the trip name)
  assert.ok(slot.innerHTML.includes('Big Sur Coast'), 'shows location separately from name');
  // inline stats must match the trip-detail panel (distance, elevation, duration, base weight)
  assert.ok(slot.innerHTML.includes('3.4 kg'), 'shows base weight like the detail panel');
  assert.ok(slot.innerHTML.includes('2 hrs'), 'shows duration like the detail panel');
  assert.ok(!slot.innerHTML.includes('View full trip history'), 'footer button removed');
  assert.ok(!slot.innerHTML.includes('tripHistory.viewAll'), 'footer i18n hook removed');

  // per-item click opens the SAME Trip Details as the history full pane
  // (user request): the journal summary subpanel (openSubPanel('journal',
  // { title: 'Trip Details', props: { mode: 'summary', readOnly: true, trip } }))
  // — identical to HistoryPanel / TripHistoryFullWidget, NOT the legacy
  // _sharedPanel.openTripDetail renderer.
  const items = slot.querySelectorAll('.thw-item');
  assert.strictEqual(items.length, 2, 'two clickable rows');
  items[1]._click({ stopPropagation() {} });
  assert.strictEqual(w.subpanels.length, 1, 'click opens the trip-details subpanel');
  assert.strictEqual(w.subpanels[0].panelId, 'journal', 'subpanel targets the journal summary view');
  assert.strictEqual(w.subpanels[0].opts.title, 'Trip Details', 'subpanel titled Trip Details');
  assert.strictEqual(w.subpanels[0].opts.props.mode, 'summary', 'summary mode');
  assert.strictEqual(w.subpanels[0].opts.props.trip.name, 'Coastal Run', 'opens the clicked trip');
  assert.strictEqual(w.opened.length, 0, 'legacy shared trip-detail fallback NOT used when the inspector exists');

  // keyboard activation
  const ev = { key: 'Enter', preventDefault() {} };
  items[0]._keydown(ev);
  assert.strictEqual(w.subpanels.length, 2, 'Enter activates row');
  assert.strictEqual(w.subpanels[1].opts.props.trip.name, 'Alpine Traverse', 'keyboard opens the focused trip');
}

// ─── fallback: no inspector → legacy shared trip-detail panel ─────────
{
  const w = buildSandbox();
  delete w.globalRightInspector;
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [{ name: 'Solo Ridge', activity: 'hike', distance: 12, completedAt: Date.now() }],
  });
  const items = slot.querySelectorAll('.thw-item');
  items[0]._click({ stopPropagation() {} });
  assert.strictEqual(w.opened.length, 1, 'no inspector → falls back to the shared trip-detail panel');
  assert.strictEqual(w.opened[0].name, 'Solo Ridge', 'fallback opens the clicked trip');
}

// ─── card tap: ONE surface, the right panel (not a modal over it) ──────
// The card used to call globalShowPanel('trip-history'), and because
// 'trip-history' is a REGISTERED inspector panel that seam takes its MODAL
// branch — so a tap stacked a full-screen overlay on top of the right panel the
// dashboard's card-tap delegate was already mounting. The card resolves through
// the one full-view seam instead, and stops the click so one tap is one mount.
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [{ name: 'Solo Ridge', activity: 'hike', distance: 12, completedAt: Date.now() }],
  });
  let stopped = 0;
  const ev = { stopPropagation() { stopped++; } };
  const tap = slot._root._listeners.click;
  assert.ok(Array.isArray(tap) && tap.length === 1, 'the card binds exactly one click handler');
  tap[0](ev);
  assert.deepStrictEqual(w.fullPanels, ['TripHistory'],
    'a card tap opens the widget full view through the canonical seam');
  assert.deepStrictEqual(w.shownPanels, [],
    'a card tap never opens the shared modal (that is what stacked on the right panel)');
  assert.strictEqual(stopped, 1, 'the card tap stops propagation so one tap = one mount');
}

// ─── fallback: no full-view seam → the old modal route ─────────────────
{
  const w = buildSandbox();
  delete w.globalOpenWidgetFullPanel;
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [{ name: 'Solo Ridge', activity: 'hike', distance: 12, completedAt: Date.now() }],
  });
  slot._root._listeners.click[0]({ stopPropagation() {} });
  assert.deepStrictEqual(w.shownPanels, ['trip-history'],
    'without the full-view seam the card still opens trip history, via the modal route');
}

// ─── empty state unchanged ────────────────────────────────────────────
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, { items: [] });
  assert.ok(slot.innerHTML.includes('trip-history-empty-cta'), 'empty state keeps CTA');
}

// ─── user request: only the LAST 2 trips show; more-than-2 indicator is
// a colored, tappable-looking footer ────────────────────────────────────
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  const trips = [];
  for (let i = 0; i < 6; i++) trips.push({ name: 'Trip ' + i, activity: 'hike', distance: 3, completedAt: Date.now() - i * 86400000 });
  s.window.mountTripHistoryWidget(slot, { items: trips });
  assert.ok(slot.innerHTML.includes('+4 more'), 'overflow indicator counts beyond the 2 shown trips');
  assert.strictEqual(slot.querySelectorAll('.thw-item').length, 2, 'only the last 2 trips render');
  assert.ok(slot.innerHTML.includes('more logged adventures') && slot.innerHTML.indexOf('var(--accent,#06b6d4)') !== -1,
    'overflow footer is accent-colored so it reads as tappable');
}

// ─── coords-only trip: activity name + formatted location (bug report) ─
// User report: a trip whose origin was raw coordinates stored the raw
// "38.9840,-3.9298" as the title and NO locationName, so the timeline
// showed the raw coords as the name and an EMPTY location. The display
// must normalize: activity label as the name, formatted 2-decimal coords
// as the location line.
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [{
      title: '38.9840,-3.9298',
      origin: '38.9840,-3.9298',
      activity: 'hike',
      distance: 12,
      completedAt: Date.now() - 86400000,
    }],
  });
  assert.ok(slot.innerHTML.includes('>hike<') || slot.innerHTML.includes('hike'),
    'coords-only trip renders the activity as the trip name');
  assert.ok(slot.innerHTML.includes('38.98, -3.93'),
    'coords-only trip renders the formatted coordinates as the location (got: ' + slot.innerHTML + ')');
  assert.ok(!slot.innerHTML.includes('38.9840,-3.9298'),
    'raw 4-decimal coords never leak into the timeline row');
}

// ─── coords-only trip WITHOUT activity: formatted coords as name ──────
{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [{ title: '38.9840,-3.9298', distance: 5, completedAt: Date.now() - 86400000 }],
  });
  assert.ok(slot.innerHTML.includes('38.98, -3.93'),
    'no activity: formatted 2-decimal coords shown as the name');
  assert.ok(!slot.innerHTML.includes('38.9840,-3.9298'),
    'no activity: raw 4-decimal coords still hidden');
}

// ─── populated header fallback matches the gallery label (user request) ─
// The widget gallery lists the widget as "Trip History"; the populated
// header used to fall back to "Trip Timeline" when the i18n dict is
// absent. Both states must fall back to "Trip History" so every surface
// (gallery, empty state, populated timeline) reads identically.
{
  const popHeader = /BaseWidget\.header\([\s\S]*?, 'Trip History', meta/.test(MODULE);
  const emptyHeader = /BaseWidget\.header\([\s\S]*?, 'Trip History', null/.test(MODULE);
  assert.ok(popHeader && emptyHeader,
    'populated + empty headers both fall back to "Trip History" (populated: ' + popHeader + ', empty: ' + emptyHeader + ')');
  assert.ok(!/BaseWidget\.header\([\s\S]*?, 'Trip History', '0 trips'/.test(MODULE),
    'empty header carries no 0-trips meta badge');
  assert.ok(!/BaseWidget\.header\([\s\S]*?, 'Trip Timeline'/.test(MODULE),
    "populated header no longer falls back to 'Trip Timeline'");
}

// ─── mini preview (collapsed card) is filled from the NEW markup ───────
// The mini figures used to be painted through queries issued BEFORE
// `slotEl.innerHTML = html`, so they read the PREVIOUS mount's nodes (the
// slot still held the last session's markup): the fresh template's literal
// "0" / empty km survived every mount. This slot reproduces real DOM
// semantics — a [data-bind] node only exists once the markup has landed.
function mkMiniSlot() {
  const el = {
    _html: '',
    _rendered: false,
    _queriedBeforeRender: false,
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); this._rendered = true; },
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector(sel) {
      const m = /^\[data-bind="([^"]+)"\]$/.exec(sel);
      if (!m) return null;
      if (!this._rendered) { this._queriedBeforeRender = true; return null; }
      const bind = m[1];
      const findRe = new RegExp('data-bind="' + bind + '"[^>]*>([^<]*)<');
      if (!findRe.test(this._html)) return null;
      const self = this;
      return {
        get textContent() {
          const hit = findRe.exec(self._html);
          return hit ? hit[1] : '';
        },
        set textContent(v) {
          const writeRe = new RegExp('(data-bind="' + bind + '"[^>]*>)[^<]*(<)');
          self._html = self._html.replace(writeRe, '$1' + String(v) + '$2');
        },
      };
    },
  };
  return el;
}

function bindText(html, bind) {
  const m = new RegExp('data-bind="' + bind + '"[^>]*>([^<]*)<').exec(html);
  return m ? m[1] : null;
}

{
  const w = buildSandbox();
  const s = loadModule(w, MODULE);
  const slot = mkMiniSlot();
  s.window.mountTripHistoryWidget(slot, {
    items: [
      { name: 'A', activity: 'hike', distance: 10, completedAt: Date.now() },
      { name: 'B', activity: 'hike', distance: 20, completedAt: Date.now() - 86400000 },
      { name: 'C', activity: 'hike', distance: 5, completedAt: Date.now() - 2 * 86400000 },
    ],
  });
  assert.strictEqual(slot._queriedBeforeRender, false,
    'mini-preview values are read from the NEW markup, never the previous render');
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-count'), '3', 'mini count shows every logged trip');
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-label'), 'trips', 'mini label pluralized for 3 trips');
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-km'), '35 km total', 'mini total sums the logged distances');

  // A second session (re-mount) must repaint the mini figures with ITS data —
  // the closed session's count must not survive.
  s.window.mountTripHistoryWidget(slot, {
    items: [{ name: 'Solo', activity: 'run', distance: 7, completedAt: Date.now() }],
  });
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-count'), '1', 're-mount repaints the count for the new session');
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-label'), 'trip', 'single-trip label is singular');
  assert.strictEqual(bindText(slot.innerHTML, 'thw-mini-km'), '7 km total', 're-mount repaints the total');
}

console.log('TripHistoryWidget.tests.js — 11 passed, 0 failed');
