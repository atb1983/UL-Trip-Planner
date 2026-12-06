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
  const calls = { planArgs: [], blockArgs: [], dialog: null, routeRows: 0, panelMounts: [], ledgerArgs: [], overlay: null };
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
    },
    // The dialog's leg rows open the shared on-trail ledger; this records the
    // call the wiring makes, with the leg it stated.
    openOnTrailDialog: function (opts) { calls.ledgerArgs.push(opts); return { close() {} }; }
  };
  sandbox.window.globalShowConfirmDialogV2 = show
    ? function (opts) {
      calls.dialog = opts;
      // A minimal overlay so `onOpen` can be exercised: it records the
      // delegated listeners and lets the test fire the press the way a tap does.
      const listeners = {};
      const overlay = {
        addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        __fire: function (type, ev) { (listeners[type] || []).forEach(function (fn) { fn(ev); }); }
      };
      calls.overlay = overlay;
      if (typeof opts.onOpen === 'function') opts.onOpen(overlay);
      return { close() {}, confirm() {} };
    }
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
    tt.assert(args && args.opts && args.opts.legAction === true,
      'and with legAction:true \u2014 this dialog is the host that wires the leg rows');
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

  // ── A leg row opens the ledger on that leg (build step 1) ─────────────
  await t.group('a leg row opens the on-trail ledger on that leg', (tt) => {
    const bodyHtml = '<div class="htfp-resupply-lines">'
      + '<div class="htfp-resupply-line">You\u2019ll need to gather 2.2 L of water</div>'
      + '<button type="button" class="htfp-resupply-line htfp-resupply-leg"'
      + ' data-htfp-resupply-leg="2" data-resupply-leg="2" data-resupply-days="3"'
      + ' data-resupply-water="2.2" data-resupply-food="0.4" data-resupply-stop="Refugio">'
      + 'Leg 2 (3d) \u2014 gather 2.2L water \u00b7 0.40kg food before Refugio</button></div>';
    const { api, calls } = build({
      planResult: { resupply: { totalResupplyPoints: 2 } },
      bodyHtml: bodyHtml
    });
    api.openResupplyDialog();
    tt.assert(calls.overlay && typeof calls.overlay.addEventListener === 'function',
      'the dialog delegates the press from its own overlay');

    const attrs = { 'data-resupply-leg': '2', 'data-resupply-days': '3', 'data-resupply-water': '2.2', 'data-resupply-food': '0.4', 'data-resupply-stop': 'Refugio' };
    const btn = { getAttribute: (k) => (k in attrs ? attrs[k] : null) };
    calls.overlay.__fire('click', {
      target: { closest: (sel) => (sel === '[data-htfp-resupply-leg]' ? btn : null) },
      preventDefault() {}, stopPropagation() {}
    });
    tt.assert(calls.ledgerArgs.length === 1, 'one press opens one ledger');
    const opts = calls.ledgerArgs[0] || {};
    tt.assert(opts.group === 'supply', 'focused on the day\'s water supply (the block the shortfall is about)');
    tt.assert(opts.leg && opts.leg.leg === 2 && opts.leg.days === 3
      && opts.leg.waterShortfallL === 2.2 && opts.leg.foodShortfallKg === 0.4
      && opts.leg.stop === 'Refugio',
      'with that leg\'s own figures \u2014 never a re-derived trip total');

    // A press somewhere else in the body is not a leg press.
    const before = calls.ledgerArgs.length;
    calls.overlay.__fire('click', {
      target: { closest: () => null }, preventDefault() {}, stopPropagation() {}
    });
    tt.assert(calls.ledgerArgs.length === before, 'a press that is not on a leg row opens nothing');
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
