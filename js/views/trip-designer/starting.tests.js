// starting.tests.js — a trip-start write must ANNOUNCE itself.
//
// The defect this pins (user report: "I updated the start trip time but the
// trip dialer and companion is not updated"): the in-place start editors write
// `td_shell_designer_draft` straight to `localStorage`, and a same-tab
// `localStorage.setItem` fires NO `storage` event — that event only reaches
// OTHER tabs. The Trip Dialer widget and the Trip Prep companion card both
// carry a live-sync subscription list (including `at:draft_saved`), but until
// now nothing dispatched it, so every one of those subscriptions was a
// listener with no producer and the surfaces kept the OLD departure.
//
// Whole-module evaluation, not a sliced-out function: `starting.mjs` is a
// plain script (globalThis assignments, no imports), so running its real
// source is what proves the seam is published AND used by the writer. Slicing
// only `tdFixPastStart` would let a broken `tdAnnounceDraftSaved` definition
// pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const startingSrc = fs.readFileSync(path.join(__dirname, 'starting.mjs'), 'utf8');

let passed = 0;
const failures = [];

/** Run one check, awaiting it, and record the outcome. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

function mkStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

/**
 * Evaluate the REAL module in a browser-shaped context: a `window` with
 * localStorage, a dispatch-capturing event target, and NOTHING else. The
 * confirm dialog seam (`window.tdShowTimeChangeConfirm`) is deliberately
 * absent, so `tdFixPastStart` takes its immediate-apply fallback — which is
 * the path a boot without the shared dialog takes.
 */
function build(seedDraft) {
  const events = [];
  const storage = mkStorage({ td_shell_designer_draft: JSON.stringify(seedDraft) });
  const win = {
    localStorage: storage,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = (init || {}).detail; },
    dispatchEvent(ev) { events.push(ev); return true; },
    // The shell's ONE draft-key seam, published by mount.mjs at boot.
    tdDraftKey: () => 'td_shell_designer_draft',
  };
  const sb = { window: win, console };
  vm.createContext(sb);
  vm.runInContext(startingSrc, sb, { filename: 'starting.mjs' });
  return { sb, win, storage, events };
}

async function run() {
  process.stdout.write('\nstarting.mjs: a start write announces itself\n');

  await check('the module publishes the announcement seam', () => {
    const { sb } = build({ startDate: '2020-01-01T06:00' });
    assert.equal(typeof sb.tdAnnounceDraftSaved, 'function',
      'window.tdAnnounceDraftSaved must exist — every start writer calls it');
  });

  await check('the announcement dispatches at:draft_saved with its detail', () => {
    const { sb, events } = build({ startDate: '2020-01-01T06:00' });
    sb.tdAnnounceDraftSaved({ source: 'test' });
    assert.equal(events.length, 1, 'exactly one event dispatched');
    assert.equal(events[0].type, 'at:draft_saved',
      'the event name the Trip Dialer widget + companion hosts already subscribe to');
    assert.deepEqual(events[0].detail, { source: 'test' },
      'callers state WHERE the change came from');
  });

  await check('a past-start repair writes the draft AND announces it', () => {
    const { sb, storage, events } = build({ startDate: '2020-01-01T06:00', startTime: '06:00' });
    // tdFixPastStart applies immediately here: no shared confirm dialog in
    // this context, which is the fallback the source documents.
    sb.tdFixPastStart(null);
    const saved = JSON.parse(storage.getItem('td_shell_designer_draft'));
    assert.equal(saved.startSource, 'now', 'the draft start source is recorded as now');
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(saved.startDate),
      'the draft start date is a fresh local ISO minute (got ' + saved.startDate + ')');
    assert.ok(Number(saved.startDate.slice(0, 4)) >= new Date().getFullYear() - 1,
      'the stored start moved forward off the 2020 value');
    const announced = events.filter((e) => e && e.type === 'at:draft_saved');
    assert.equal(announced.length, 1,
      'the writer announced exactly one draft save (got ' + announced.length + ')');
    assert.equal(announced[0].detail && announced[0].detail.source, 'fix-start',
      'the announcement names the fix-start source');
  });

  process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n');
  if (failures.length) {
    failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
    process.exitCode = 1;
  }
}

run();
