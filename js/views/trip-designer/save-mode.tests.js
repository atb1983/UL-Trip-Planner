// Focused suite for the Save CTA's three states.
//
// User request 2026-11-19: "if the route is saved but we changed some element
// (i.e. round trip or adding a new waypoint) it should say update route and
// allow me to save it again" — and the same report showed the caption still
// reading "Save to Routes" while the button was disabled in its Saved state.
//
// The MODE is signature equality: a record whose chain still matches is SAVED
// (grey, check, disabled); a record whose chain moved on is UPDATE (pressable);
// no record is SAVE. This runs the real painter against a minimal DOM so the
// rule is pinned where it is decided.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, 'where-route-actions.mjs'), 'utf8');
const START = 'globalThis.tdRefreshRouteActions = function';
const start = src.indexOf(START);
if (start === -1) throw new Error('tdRefreshRouteActions is not defined');
const fnSrc = src.slice(start, src.indexOf('\n};', start) + 3);

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (err) {
    failures.push(name + ': ' + err.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

function mkLabel(text) {
  return {
    textContent: text,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
  };
}

function harness(opts) {
  const label = mkLabel('Save to My Routes');
  const ico = { innerHTML: 'save-ico' };
  const saveBtn = {
    hidden: false,
    disabled: false,
    attrs: {},
    classes: new Set(),
    setAttribute(k, v) { this.attrs[k] = v; },
    classList: {
      toggle(cls, on) { if (on) saveBtn.classes.add(cls); else saveBtn.classes.delete(cls); },
    },
    querySelector(sel) {
      if (sel === '#td-route-save-label') return label;
      if (sel === '[data-i18n]') return null; // the walker owns that attribute
      if (sel === '.td-route-action-ico') return ico;
      return null;
    },
  };
  const calcLabel = mkLabel('');
  const calcBtn = {
    hidden: false,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector: () => calcLabel,
  };
  const box = { hidden: false };
  const applied = { hidden: true };
  const nodes = {
    '#td-route-actions': box,
    '#td-route-calc': calcBtn,
    '#td-route-save': saveBtn,
    '#td-route-applied': applied,
  };
  const state = opts.state;
  const canvas = {
    _tdManualRoute: opts.manual ? { waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] } : null,
    _tdRoute: opts.appliedId ? { id: opts.appliedId, waypoints: [] } : null,
    _tdRouteChainSig: opts.base || null,
    querySelector: (sel) => nodes[sel] || null,
  };
  const ctx = {
    globalThis: {
      tdRouteChainSignature: () => opts.now,
      tdPaintRouteCard: () => {},
      UL_ICONS: { svgCheck: '<svg class="ul-ico-svg"></svg>' },
    },
    window: {
      TripMapPreviewCard: { actionState: () => ({ canCalculate: true, canSave: false }) },
      SavedRoutesPanel: { saveRoute: () => null },
      RouteUiHelpers: { routeSteps: () => [] },
      UL_ICONS: { svgCheck: '<svg class="ul-ico-svg"></svg>' },
    },
    tdGetState: () => state,
    orderedTripPoints: () => [],
    _tdBindRouteActionsStore: () => {},
    tdI18nText: (key, fallback) => fallback,
    Object, Array, String, Number, Math, isFinite,
    setTimeout, clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc, ctx);
  ctx.globalThis.tdRefreshRouteActions(canvas, state);
  return { saveBtn, label, ico, canvas };
}

check('a saved chain that still matches reads Saved and is not pressable', () => {
  const h = harness({
    now: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    base: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    state: { routeId: 'sr-1' },
    manual: true,
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'saved');
  assert.equal(h.saveBtn.disabled, true, 'no click while the record describes this chain');
  assert.equal(h.saveBtn.classes.has('is-saved'), true, 'grey state');
  assert.equal(h.label.textContent, 'Saved');
  assert.equal(h.label.attrs['data-i18n'], 'designer.route.savedLabel');
});

check('changing the chain turns it into a pressable Update', () => {
  // Round trip toggled: same places, different shape.
  const h = harness({
    now: 'walk|r|1.00000,2.00000;3.00000,4.00000',
    base: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    state: { routeId: 'sr-1' },
    manual: true,
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'update');
  assert.equal(h.saveBtn.disabled, false, 'the user can save it again');
  assert.equal(h.saveBtn.classes.has('is-saved'), false, 'not greyed');
  assert.equal(h.label.textContent, 'Update route');
  assert.equal(h.label.attrs['data-i18n'], 'designer.where.updateRoute');
});

check('a new waypoint does the same', () => {
  const h = harness({
    now: 'walk|o|1.00000,2.00000;5.00000,6.00000;3.00000,4.00000',
    base: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    state: { routeId: 'sr-1' },
    manual: true,
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'update');
  assert.equal(h.saveBtn.disabled, false);
});

check('nothing saved yet keeps the plain Save', () => {
  const h = harness({
    now: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    base: null,
    state: { routeId: '' },
    manual: true,
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'save');
  assert.equal(h.saveBtn.disabled, false);
  assert.equal(h.label.textContent, 'Save to My Routes');
});

check('the painter subscribes once, so a shape toggle reaches it', () => {
  assert.ok(/function _tdBindRouteActionsStore\(/.test(src), 'the binder exists');
  assert.ok(/store\.onChange\(function[\s\S]{0,120}tdRefreshRouteActions|store\.onChange\(function[\s\S]{0,120}_tdScheduleRouteActionsRefresh/.test(src),
    'a store subscription re-evaluates the CTA');
  assert.ok(/_tdBindRouteActionsStore\(canvasEl\);/.test(fnSrc),
    'the painter arms it on first call');
});

check('a saved record whose baseline is gone still reads Update', () => {
  // The state the user reported: the trip has a routeId but no recorded chain
  // baseline (it was edited, or the record predates the signature rule).
  const h = harness({
    now: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    base: null,
    state: { routeId: 'sr-1' },
    manual: true,
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'update',
    'an existing record is never offered as a plain Save');
  assert.equal(h.saveBtn.disabled, false);
  assert.equal(h.label.textContent, 'Update route');
});

check('the applied handle id is enough to offer Update', () => {
  const h = harness({
    now: 'walk|o|1.00000,2.00000;3.00000,4.00000',
    base: null,
    state: { routeId: '' },
    manual: true,
    appliedId: 'sr-9',
  });
  assert.equal(h.saveBtn.attrs['data-save-mode'], 'update');
  assert.equal(h.label.textContent, 'Update route');
});

check('dropping a route for an edit keeps its library id', () => {
  const mapSrc = fs.readFileSync(path.join(__dirname, 'map.mjs'), 'utf8');
  const s = mapSrc.indexOf('globalThis.tdInvalidateInlineRoute = function');
  const invalidate = mapSrc.slice(s, mapSrc.indexOf('\n};', s) + 3);
  assert.equal(/state\.routeId\s*=\s*''/.test(invalidate), false,
    'the identifier is what Update needs, so the drop must not erase it');
  assert.ok(/The IDENTIFIER survives/.test(invalidate),
    'and the rule is documented where it is applied');
});

process.stdout.write(`\n${passed} passed, ${failures.length} failed\n`);
failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
process.exit(failures.length ? 1 : 0);
