/**
 * ResupplyDialog.tests.js — ONE resupply dialog, two doors.
 * ==========================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The water card's resupply fuel tile and the hydration widget's carry-limit
 * advisory both state "Resupply needed" and neither explained it: one was a
 * static div, the other only offered "Plan stops". They now open the SAME
 * dialog (user request 2026-12-06), and this file pins the contract that keeps
 * them one dialog rather than two lookalikes:
 *
 *   1. the body is the PLANNER'S block (`resupplyPlanHtml`), asked with
 *      `hideConfig` so the panel's own settings shortcut cannot appear as a
 *      dead control inside a modal;
 *   2. the figures come from `tripPlanResult` — the canonical reader — and a
 *      `draft` opt is forwarded to it, never a second derivation;
 *   3. no plan to state (no trip / no shortfall) means NO dialog: the caller
 *      keeps its own door instead of opening an empty warning;
 *   4. "Plan stops" is the confirmation, and it opens the trip route card —
 *      the surface that owns resupply tagging;
 *   5. the copy is the shared dictionary's, not a second set of English strings.
 *
 * Run:    node src/views/widgets/ResupplyDialog.tests.js
 */

'use strict';

const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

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

const source = fs.readFileSync(path.join(__dirname, 'ResupplyDialog.mjs'), 'utf8');
// The harness has no loader: drop the two imports and supply their bindings —
// exactly what the bundle gives the module (tripPlanResult from the scenario
// service, resupplyPlanHtml from the shared block renderer).
const body = source
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[\s\S]*?;\s*$/m, '')
  .replace(/^\s*export\s+/gm, '');

function build({ planResult = null, bodyHtml = '<div class="htfp-resupply">plan</div>', show = true } = {}) {
  const calls = { planArgs: [], blockArgs: [], dialog: null, routeRows: 0, panelMounts: [] };
  const sandbox = {
    console,
    window: {},
    tripPlanResult: function () {
      calls.planArgs.push(Array.prototype.slice.call(arguments));
      return planResult;
    },
    resupplyPlanHtml: function (result, t, esc, opts) {
      calls.blockArgs.push({ result: result, opts: opts, tType: typeof t, escType: typeof esc });
      return bodyHtml;
    }
  };
  sandbox.window.globalShowConfirmDialogV2 = show
    ? function (opts) { calls.dialog = opts; return { close() {}, confirm() {} }; }
    : undefined;
  sandbox.window.globalOpenWidgetFullPanel = function (name) { calls.routeRows++; calls.routePanel = name; return true; };
  sandbox.window.globalRightInspector = { mountPanel: function (id) { calls.panelMounts.push(id); } };
  vm.createContext(sandbox);
  vm.runInContext(body + '\n;globalThis.__api = { openResupplyDialog: openResupplyDialog, resupplyDialogBodyHtml: resupplyDialogBodyHtml, resupplyDialogHasPlan: resupplyDialogHasPlan };', sandbox);
  return { api: sandbox.__api, calls, sandbox };
}

async function runTests() {
  const t = new SimpleTester();

  await t.group('the body IS the planner block, asked to hide its panel-only shortcut', (tt) => {
    const { api, calls } = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    const html = api.resupplyDialogBodyHtml({ resupply: { totalResupplyPoints: 1 } });
    tt.assert(html.indexOf('htfp-resupply') !== -1, 'the dialog body is the shared resupply block');
    const args = calls.blockArgs[calls.blockArgs.length - 1];
    tt.assert(args && args.opts && args.opts.hideConfig === true,
      'the block is asked with hideConfig:true (the panel\'s settings CTA would be dead in a modal)');
    tt.assert(args && args.tType === 'function' && args.escType === 'function',
      'the block is given the dialog\'s own translator and escaper');
  });

  await t.group('the figures come from tripPlanResult — the canonical reader', (tt) => {
    const { api, calls } = build({ planResult: { resupply: { totalResupplyPoints: 2 } } });
    api.openResupplyDialog();
    tt.assert(calls.planArgs.length === 1 && calls.planArgs[0].length === 0,
      'no draft opt → the live trip plan is read (no argument)');
    tt.assert(calls.blockArgs.length === 1 && calls.blockArgs[0].result
      && calls.blockArgs[0].result.resupply.totalResupplyPoints === 2,
      '…and the plan it returned is what the block renders');
  });

  await t.group('a stated draft is forwarded, never re-derived here', (tt) => {
    const { api, calls } = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    const draft = { startDate: '2026-12-07' };
    api.openResupplyDialog({ draft: draft });
    tt.assert(calls.planArgs.length === 1 && calls.planArgs[0][0] === draft,
      'openResupplyDialog({draft}) asks the plan reader for THAT draft');
  });

  await t.group('no plan to state means no dialog (never an empty warning)', (tt) => {
    const empty = build({ planResult: null, bodyHtml: '' });
    tt.assert(empty.api.resupplyDialogHasPlan(null) === false, 'resupplyDialogHasPlan(false-y block) is false');
    tt.assert(empty.api.openResupplyDialog() === null && empty.calls.dialog === null,
      'openResupplyDialog returns null and shows nothing when the block renders empty');
    const noHost = build({ planResult: { resupply: {} }, show: false });
    tt.assert(noHost.api.openResupplyDialog() === null,
      'a shell with no dialog host gets null (the caller keeps its own door)');
  });

  await t.group('"Plan stops" is the action, and it opens the trip route card', (tt) => {
    const { api, calls } = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    api.openResupplyDialog();
    tt.assert(calls.dialog && calls.dialog.confirmLabel === 'Plan stops',
      'the confirm button reads "Plan stops" (the advisory CTA\'s own words)');
    tt.assert(calls.dialog && calls.dialog.cancelLabel === 'Close',
      'and the second button is a plain Close');
    tt.assert(calls.dialog && calls.dialog.title === 'Resupply plan',
      'the dialog is titled with the plan\'s own name');
    tt.assert(calls.dialog && calls.dialog.type === 'warning',
      'it is painted as a warning (it states a shortfall)');
    tt.assert(typeof calls.dialog.onConfirm === 'function', 'confirm carries the action');
    calls.dialog.onConfirm();
    tt.assert(calls.routeRows === 1 && calls.routePanel === 'TripRoute',
      'confirm opens the route card through the canonical opener (got ' + calls.routePanel + ')');
  });

  await t.group('the host may take the action over (the AT\'s own route tab)', (tt) => {
    const { api, calls } = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    let took = 0;
    api.openResupplyDialog({ onPlanStops: function () { took++; } });
    calls.dialog.onConfirm();
    tt.assert(took === 1 && calls.routeRows === 0,
      'onPlanStops wins over the default route opener');
    // A throwing override must not swallow the press: the default door runs.
    const second = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    second.api.openResupplyDialog({ onPlanStops: function () { throw new Error('no tab'); } });
    second.calls.dialog.onConfirm();
    tt.assert(second.calls.routeRows === 1,
      'a throwing onPlanStops falls through to the route card (no dead press)');
  });

  await t.group('the route opener falls back to a direct mount when the shared opener is absent', (tt) => {
    const { api, calls, sandbox } = build({ planResult: { resupply: { totalResupplyPoints: 1 } } });
    sandbox.window.globalOpenWidgetFullPanel = undefined;
    api.openResupplyDialog();
    calls.dialog.onConfirm();
    tt.assert(calls.panelMounts.length === 1 && calls.panelMounts[0] === 'TripRouteFull',
      'pre-load shell → mounts TripRouteFull directly');
  });

  await t.group('both doors import the ONE dialog (no second copy of the copy)', (tt) => {
    const nl = fs.readFileSync(path.join(__dirname, 'NearbyTrailsWidget.mjs'), 'utf8');
    const ht = fs.readFileSync(path.join(__dirname, 'HydrationTrackerWidget.mjs'), 'utf8');
    tt.assert(/from '\/js\/widgets\/ResupplyDialog\.mjs'/.test(nl),
      'the water card imports the shared dialog');
    tt.assert(/from '\/js\/widgets\/ResupplyDialog\.mjs'/.test(ht),
      'the hydration advisory imports the same module');
    tt.assert(nl.indexOf("data-wr-resupply-dialog") !== -1 && nl.indexOf('openResupplyDialog()') !== -1,
      'the water card\'s resupply tile opens it');
    tt.assert(ht.indexOf('data-ht-resupply-dialog') !== -1 && ht.indexOf('openResupplyDialog()') !== -1,
      'the advisory\'s own sentence opens it');
  });

  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

runTests();
