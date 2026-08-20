/**
 * SummaryFullWidget.tests.js — Trip Summary panel widget tests.
 *
 * Coverage:
 *   1. Static source check — mount functions + real-timeline helpers.
 *   2. Trip Stats card renders the REAL timeline rows (Started / Finished /
 *      Elapsed between the actual deploy and completion stamps — user
 *      request: the sf-card must show the true elapsed time between
 *      starting and finishing the trip).
 *   3. No timestamps → no timeline rows.
 *   4. Active trip (deploy stamp, no completion) → Started + elapsed so
 *      far, no Finished row.
 *
 * Run:    node src/views/widgets/SummaryFullWidget.tests.js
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

const mjsSrc = fs.readFileSync(path.join(__dirname, 'SummaryFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    localStorage: {
      getItem() { return null; },
      setItem() {},
      removeItem() {},
    },
    atReadTripDraft: opts.draft !== undefined ? function () { return opts.draft; } : function () { return null; },
    atDeriveTripState: opts.state ? function () { return opts.state; } : function () { return 'pre-deploy'; },
    atComputeWeatherScore: opts.score !== undefined ? function () { return opts.score; } : function () { return 85; },
    atLoadConfirmState: opts.confirmState ? function () { return opts.confirmState; } : function () { return {}; },
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { setAttribute() {}, appendChild() {} }; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sandbox: sb, window: win };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SummaryFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements (legacy include pipeline)');
    t.assert(/window\.mountSummaryFull\s*=/.test(mjsSrc)
      && /window\.unmountSummaryFull\s*=/.test(mjsSrc),
      'mount + unmount attached to window');
    t.assert(/WidgetRegistry\.register\('SummaryFull'/.test(mjsSrc),
      'registered as SummaryFull in WidgetRegistry');
    // Real-timeline helpers (user request): the stats card reads the
    // confirm-state deploy/completion stamps.
    t.assert(/mission_deployed_at/.test(mjsSrc) && /mission_completed_at/.test(mjsSrc),
      'Trip Stats reads the real deploy + completion stamps');
    t.assert(/function _fmtElapsed/.test(mjsSrc) && /function _fmtStamp/.test(mjsSrc),
      'elapsed + stamp formatters exist');
  });

  const DRAFT = { origin: 'Sierra', activity: 'hike', durationDays: 3, distance: 42 };

  await tester.group('Trip Stats card shows the REAL started / finished / elapsed timeline', (t) => {
    // Deploy 2d 5h before completion → elapsed "2d 5h 0m".
    const complete = Date.now();
    const deployed = complete - (2 * 86400000 + 5 * 3600000);
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'complete',
      score: 88,
      confirmState: { mission_deployed_at: String(deployed), mission_completed_at: String(complete) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Trip Stats') !== -1, 'stats card renders');
    t.assert(html.indexOf('🕐 Started') !== -1, 'Started row present');
    t.assert(html.indexOf('🏁 Finished') !== -1, 'Finished row present');
    t.assert(html.indexOf('⏳ Elapsed') !== -1, 'Elapsed row present');
    t.assert(html.indexOf('2d 5h 0m') !== -1,
      'elapsed is the REAL start→finish gap (got ' + html.slice(html.indexOf('⏳ Elapsed'), html.indexOf('⏳ Elapsed') + 60) + ')');
  });

  await tester.group('Trip Stats card hides the timeline when no deploy stamp exists', (t) => {
    const ctx = buildSandbox({ draft: DRAFT, state: 'pre-deploy', score: 80, confirmState: {} });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Trip Stats') !== -1, 'stats card still renders');
    t.assert(html.indexOf('🕐 Started') === -1 && html.indexOf('⏳ Elapsed') === -1,
      'no timeline rows without a deploy stamp');
  });

  await tester.group('Active trip shows Started + elapsed so far, no Finished row', (t) => {
    // Deployed 90 minutes ago, still active → elapsed ~1h 30m, no finish.
    const deployed = Date.now() - 90 * 60000;
    const ctx = buildSandbox({
      draft: DRAFT,
      state: 'active',
      score: 85,
      confirmState: { mission_deployed_at: String(deployed) },
    });
    const slot = buildMockSlot();
    ctx.window.mountSummaryFull(slot, { draft: DRAFT });
    const html = slot._innerHTML;
    t.assert(html.indexOf('🕐 Started') !== -1 && html.indexOf('⏳ Elapsed') !== -1,
      'Started + Elapsed rows render while the trip is live');
    t.assert(html.indexOf('🏁 Finished') === -1,
      'no Finished row until the trip is completed');
    t.assert(/1h (29|30)m/.test(html), 'elapsed so far is the live gap since deploy');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

runTests();
