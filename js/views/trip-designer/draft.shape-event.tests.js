/**
 * draft.shape-event.tests.js — a date edit ANNOUNCES the new trip shape.
 * =====================================================================
 *
 * The gear pack reconciles the plan's rows against the trip's SHAPE (a day
 * hike drops the night's quilt). Nothing told it when a designer save moved
 * that shape, so the reconcile waited for a remount (user request 2026-11-20:
 * "emit a trip-shape event from the designer's draft save so the pack
 * reconciles the moment dates change").
 *
 * These assertions pin the emitter itself: it fires when the window/shape
 * moves, and stays quiet otherwise — a save that only renamed the trip must not
 * wake every surface.
 *
 * Run:  node js/views/trip-designer/draft.shape-event.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; console.log('  ✗ ' + msg); }
}

const src = fs.readFileSync(path.join(__dirname, 'draft.mjs'), 'utf8');

function buildSandbox() {
  const events = [];
  class CustomEventStub {
    constructor(type, opts) { this.type = type; this.detail = (opts && opts.detail) || null; }
  }
  const sandbox = {
    console,
    CustomEvent: CustomEventStub,
    setTimeout, clearTimeout,
    localStorage: {
      _s: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._s, k) ? this._s[k] : null; },
      setItem(k, v) { this._s[k] = String(v); },
      removeItem(k) { delete this._s[k]; }
    },
    addEventListener() {}, removeEventListener() {},
    dispatchEvent(ev) { events.push(ev); return true; }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { sandbox, events };
}

// ── the contract ───────────────────────────────────────────────────────────
{
  const { sandbox, events } = buildSandbox();
  const emit = sandbox.tdEmitTripShapeChanged;
  assert(typeof emit === 'function', 'the designer publishes tdEmitTripShapeChanged');

  const overnight = { startDate: '2026-08-20T08:00', durationDays: 1.6, durationSource: 'overnight', tripType: 'overnight' };
  const day = { startDate: '2026-08-20T08:00', durationDays: 0.5, durationSource: '', tripType: 'day' };
  assert(emit(overnight, day) === true, 'overnight → day dispatches');
  assert(events.length === 1 && events[0].type === 'td:trip-shape-changed',
    'the event is td:trip-shape-changed (got ' + JSON.stringify(events.map((e) => e.type)) + ')');
  assert(events[0].detail && events[0].detail.after === day && events[0].detail.before === overnight,
    'the detail carries both documents so a listener can compare them itself');
  assert(/overnight/.test(events[0].detail.prevShape) && events[0].detail.shape.indexOf('overnight') === -1,
    'and the two shape signatures state the change');

  // The same shape saved again is not news: autosave runs on every keystroke.
  const same = Object.assign({}, day, { tripName: 'Renamed' });
  assert(emit(day, same) === false, 'a rename dispatches nothing');
  assert(events.length === 1, 'still one event');

  // A date move on a trip of the SAME shape still moves sunrise, so it fires.
  const laterDay = Object.assign({}, day, { startDate: '2026-08-21T08:00' });
  assert(emit(day, laterDay) === true, 'a start-date move dispatches even when the shape alias is unchanged');
  assert(events.length === 2, 'the second event landed');

  // Malformed/absent documents never throw and never fire.
  assert(emit(null, null) === false && emit(undefined, {}) === false,
    'absent or empty documents are silent');
  // The shape ALIAS is part of the signature: a draft that stops declaring
  // itself overnight is announcing a change, even with the same window.
  assert(emit(day, { startDate: '2026-08-20T08:00', durationDays: 0.5 }) === true,
    'dropping the shape alias dispatches (the window alone does not state the shape)');
  assert(emit(null, undefined) === false && emit(null, { name: 'x' }) === false,
    'documents that name no window are silent');
}

// ── the writer calls it ────────────────────────────────────────────────────
assert(/globalThis\.tdEmitTripShapeChanged = function/.test(src),
  'the emitter has ONE definition');
assert(/window\.localStorage\.setItem\(key, JSON\.stringify\(draft\)\);\s*\n\s*\/\/[\s\S]{0,400}tdEmitTripShapeChanged\(existingDoc, draft\)/.test(src),
  'tdSaveDraft announces the change right after it writes the draft');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
