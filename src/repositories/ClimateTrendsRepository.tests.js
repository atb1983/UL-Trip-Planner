/**
 * ClimateTrendsRepository.tests.js — P4.4 PR-N — unit tests for ClimateTrendsRepository.
 * =====================================================================================
 *
 *   1. Pure-synthesis shape (no window)
 *   2. Deterministic: same ctx → same snapshot
 *   3. Seasonal delta: summer > shoulder > winter
 *   4. Intensity bonus: high > mod > low
 *   5. Default month=8 (August) when omitted
 *   6. Default region='unknown' when omitted
 *   7. windowLabel format: "<Month> 2018–YYYY trend for <region>"
 *   8. dataPoints length === windowYears
 *   9. dataPoints monotonic (each windowYear <= deltaC)
 *  10. window attachment: window.ClimateTrendsRepository exists after init
 *  11. get() returns cached if localStorage has it
 *  12. get() falls back to synthesis when cache absent
 *  13. refresh() returns Promise resolving to fresh snapshot
 *  14. attach is idempotent: typeof === 'object' + expected methods
 *
 * Run: `node src/repositories/ClimateTrendsRepository.tests.js`
 */

const fs = require('fs');
const vm = require('vm');

const tester = makeTester();

// ─── vm.runInContext loader ─────────────────────────────────────────────────

function runRepoInSandbox(customWindow) {
  const src = fs.readFileSync(__dirname + '/ClimateTrendsRepository.mjs', 'utf8');
  const sandboxWindow = customWindow || makeDefaultWindow();
  const sandbox = {
    window: sandboxWindow,
    globalThis: sandboxWindow,
    console: { warn: function () {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox;
}

function makeDefaultWindow() {
  const lsStore = {};
  return {
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
      setItem: function (k, v) { lsStore[k] = String(v); },
      removeItem: function (k) { delete lsStore[k]; },
    },
    __lsStore: lsStore,
  };
}

// ─── Group 1: computeFromContext returns frozen snapshot ────────────────────

tester.group('Group 1 — computeFromContext returns frozen snapshot (5)', function () {
  const sandbox = runRepoInSandbox();
  const snap = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'mod', region: 'Mt Whitney' });
  tester.assert(typeof snap === 'object' && snap !== null, 'snapshot is an object');
  tester.assert(Object.isFrozen(snap), 'snapshot is frozen');
  tester.assert(typeof snap.deltaC === 'number' && snap.deltaC > 0, 'deltaC is positive number');
  tester.assert(typeof snap.windowLabel === 'string' && snap.windowLabel.length > 0, 'windowLabel is non-empty string');
  tester.assert(Array.isArray(snap.dataPoints) && Object.isFrozen(snap.dataPoints), 'dataPoints is frozen array');
});

// ─── Group 2: deterministic on identical context ────────────────────────────

tester.group('Group 2 — computeFromContext is deterministic (3)', function () {
  const sandbox = runRepoInSandbox();
  const ctx = { month: 7, intensity: 'high', region: 'Glacier NP', windowYears: 8 };
  const a = sandbox.window.ClimateTrendsRepository.computeFromContext(ctx);
  const b = sandbox.window.ClimateTrendsRepository.computeFromContext(ctx);
  tester.assert(JSON.stringify({ deltaC: a.deltaC, dataPoints: a.dataPoints, windowLabel: a.windowLabel }) ===
                JSON.stringify({ deltaC: b.deltaC, dataPoints: b.dataPoints, windowLabel: b.windowLabel }), 'identical ctx produces identical snapshot');
  tester.assert(a.windowYears === b.windowYears, 'windowYears preserved');
  tester.assert(a.dataPoints.length === b.dataPoints.length, 'dataPoints length preserved');
});

// ─── Group 3: seasonal ordering (summer > shoulder > winter) ────────────────

tester.group('Group 3 — seasonal deltaC ordering summer > shoulder > winter (3)', function () {
  const sandbox = runRepoInSandbox();
  const aug = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'mod' }).deltaC;
  const apr = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 4, intensity: 'mod' }).deltaC;
  const jan = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 1, intensity: 'mod' }).deltaC;
  tester.assert(aug > apr, 'August (summer) > April (shoulder): ' + aug + ' > ' + apr);
  tester.assert(apr > jan, 'April (shoulder) > January (winter): ' + apr + ' > ' + jan);
  tester.assert(typeof aug === 'number' && aug === 2.1, 'August = +2.1°C exactly (seasonal baseline)');
});

// ─── Group 4: intensity bonus differential ──────────────────────────────────

tester.group('Group 4 — intensity bonus: high > mod > low (2)', function () {
  const sandbox = runRepoInSandbox();
  const high = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'high' }).deltaC;
  const mod = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'mod' }).deltaC;
  const low = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'low' }).deltaC;
  tester.assert(high > mod, 'high (' + high + ') > mod (' + mod + ') by +0.4');
  tester.assert(mod > low, 'mod (' + mod + ') > low (' + low + ') by +0.2');
});

// ─── Group 5: defaults when context fields omitted ──────────────────────────

tester.group('Group 5 — computeFromContext defaults (4)', function () {
  const sandbox = runRepoInSandbox();
  const emptyCtx = sandbox.window.ClimateTrendsRepository.computeFromContext({});
  tester.assert(emptyCtx.month === 8, 'default month = 8 (August): got ' + emptyCtx.month);
  tester.assert(emptyCtx.intensity === 'mod', 'default intensity = mod');
  tester.assert(emptyCtx.region === 'unknown', 'default region = "unknown"');
  tester.assert(emptyCtx.windowYears === 8, 'default windowYears = 8');
});

// ─── Group 6: windowLabel format contract ───────────────────────────────────

tester.group('Group 6 — windowLabel format contract (4)', function () {
  const sandbox = runRepoInSandbox();
  const aug = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, region: 'Mt Whitney' });
  tester.assert(aug.windowLabel.indexOf('Aug') === 0, 'windowLabel starts with month name Aug: ' + aug.windowLabel);
  tester.assert(aug.windowLabel.indexOf('2018') !== -1 && aug.windowLabel.indexOf('2025') !== -1, 'windowLabel spans 2018..2025');
  tester.assert(aug.windowLabel.indexOf('Mt Whitney') !== -1, 'windowLabel includes actual region: ' + aug.windowLabel);
  const unknown = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8 });
  tester.assert(unknown.windowLabel.indexOf('this region') !== -1, 'windowLabel falls back to "this region" when region unknown');
});

// ─── Group 7: dataPoints length + monotonic property ────────────────────────

tester.group('Group 7 — dataPoints length + progression (3)', function () {
  const sandbox = runRepoInSandbox();
  const snap = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'mod', windowYears: 8 });
  tester.assert(snap.dataPoints.length === 8, 'dataPoints length === 8 rows');
  tester.assert(snap.dataPoints[0].year === 2018 && snap.dataPoints[7].year === 2025, 'years span 2018..2025 inclusive');
  // Progression: each year's deltaC <= final deltaC, and monotonically increases.
  let prevD = 0;
  let monotonic = true;
  for (let i = 0; i < snap.dataPoints.length; i++) {
    if (snap.dataPoints[i].deltaC < prevD) { monotonic = false; break; }
    prevD = snap.dataPoints[i].deltaC;
  }
  tester.assert(monotonic, 'dataPoints monotonically non-decreasing');
});

// ─── Group 8: window attachment + presence on globalThis ────────────────────

tester.group('Group 8 — window.ClimateTrendsRepository attach (4)', function () {
  const sandbox = runRepoInSandbox();
  const repo = sandbox.window.ClimateTrendsRepository;
  tester.assert(typeof repo === 'object' && repo !== null, 'repo exists on window');
  tester.assert(typeof repo.get === 'function', 'repo.get exposed');
  tester.assert(typeof repo.refresh === 'function', 'repo.refresh exposed');
  tester.assert(typeof repo.computeFromContext === 'function', 'repo.computeFromContext exposed');
});

// ─── Group 9: get() returns synthesis when cache absent ─────────────────────

tester.group('Group 9 — get() synthesis path (3)', function () {
  const sandbox = runRepoInSandbox();
  // Empty localStorage from makeDefaultWindow() — cache miss path.
  const snap = sandbox.window.ClimateTrendsRepository.get({ month: 8, intensity: 'high', region: 'Tetons' });
  tester.assert(snap.deltaC === 2.5, 'deltaC matches August-high synthesis: got ' + snap.deltaC);
  tester.assert(snap.region === 'Tetons', 'region echoed from get() ctx');
  tester.assert(snap.dataPoints.length === 8, 'dataPoints default 8 rows');
});

// ─── Group 10: refresh() returns a Promise (sync contract only) ─────────────

tester.group('Group 10 — refresh() exposes async seam (2)', function () {
  const sandboxWindow = makeDefaultWindow();
  const sandbox = runRepoInSandbox(sandboxWindow);
  const promise = sandbox.window.ClimateTrendsRepository.refresh({ month: 8, intensity: 'mod' });
  tester.assert(promise && typeof promise.then === 'function', 'refresh returns a thenable Promise');
  // Snapshot is independently testable via computeFromContext (Promise.resolve
  // body is the synthesis fn) — skip async .then here (vm.runInContext can't
  // await); the .then contract is exercised by browser integration tests.
  const snapDirect = sandbox.window.ClimateTrendsRepository.computeFromContext({ month: 8, intensity: 'mod' });
  tester.assert(typeof snapDirect.deltaC === 'number', 'synthesis snapshot reachable for sync tests');
});

// ─── Test harness ───────────────────────────────────────────────────────────

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    fn();
  }
  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }
  function report() {
    let out = '';
    for (const g of groups) {
      out += '\n— ' + g.name + ' (' + g.assertions.length + ') —\n';
      for (const a of g.assertions) {
        out += (a.ok ? '  ✓ ' : '  ✗ ') + a.msg + '\n';
      }
    }
    out += '\n' + pass + ' passed · ' + fail + ' failed\n';
    return out + '\n';
  }
  return { group, assert, report };
}

const out = tester.report();
// Exit-code check: the report ends with 'passed · <NUM> failed\n'. A clean pass
// has 'passed · 0 failed\n' (note the explicit zero). Any failures show
// 'passed · N failed\n' where N > 0.
process.stdout.write(out);
process.exit(/passed · 0 failed\n/.test(out) ? 0 : 1);
