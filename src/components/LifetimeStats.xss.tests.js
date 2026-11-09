/**
 * LifetimeStats.xss.tests.js — XSS regression gate for the two lifetime-stats
 * HTML boundaries (AGENTS.md §3.6/§6.2):
 *
 *   1. DashboardController.html → globalRefreshDashboardExtras()
 *      (the hovering "Lifetime Performance" tooltip). User-controlled
 *      activity names and location names used to be interpolated raw
 *      into `tooltipTarget.innerHTML`.
 *
 *   2. LifetimeStats.html → globalOpenLifetimeStatsModal()
 *      (the deep-dive stats modal). User-controlled trip titles, activity
 *      names and location names used to be interpolated raw into `bodyHtml`.
 *
 * Both builders now escape every label/value through the `window.escapeHtml`
 * seam (SystemController) with an inline fallback. This test runs the real
 * builders with markup-carrying user data and asserts the output carries
 * entities, never raw tags. `statsLabel` is written via `textContent`
 * (asserted: its innerHTML stays untouched).
 *
 * Run: node src/components/LifetimeStats.xss.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error(name + ' not found in source');
  const endMarker = src.indexOf('\n}\n', start);
  if (endMarker === -1) throw new Error(name + ' closing brace not found');
  return src.slice(start, endMarker + 3);
}

const DASH_SRC = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'DashboardController.html'), 'utf8');
const LS_SRC = fs.readFileSync(path.join(__dirname, 'LifetimeStats.html'), 'utf8');
const LS_SCRIPT = LS_SRC.match(/<script>([\s\S]*?)<\/script>/);
if (!LS_SCRIPT) throw new Error('LifetimeStats.html has no inline <script> block');

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.log('  ✗ ' + msg); }
}

// User data carrying markup in every user-controlled slot:
// trip title (longest/heaviest trip), activity name, location name.
const MALICIOUS_LOGS = [{
  title: '<img src=x onerror=alert(1)>',
  actualDist: '42',
  actualDur: '5',
  actualWeight: '12',
  timestamp: Date.now() - 24 * 60 * 60 * 1000,
  briefing: { score: { value: 90 } },
  missionParams: {
    activity: '<svg onload=alert(2)>',
    locationLabel: '<script>alert(3)</script>, Ciudad Real',
  },
  tripVibe: 'epic',
}];

function buildSandbox() {
  const elements = {};
  function makeEl(id) {
    return {
      id,
      innerHTML: '',
      innerText: '',
      textContent: '',
      style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      removeAttribute() {},
      appendChild() {},
      querySelector: () => null,
    };
  }
  const documentStub = {
    readyState: 'complete',
    getElementById: (id) => {
      if (!elements[id]) elements[id] = makeEl(id);
      return elements[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeEl('created'),
    addEventListener() {},
    body: { appendChild() {} },
    head: { appendChild() {} },
  };
  const store = {};
  const localStorageStub = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const captured = { bodyHtml: null };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    window: {},
    document: documentStub,
    localStorage: localStorageStub,
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    journalRepo: { getAll: () => MALICIOUS_LOGS },
    lastApiResult: null,
    setTimeout: (fn) => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    Date, Math, JSON, Object, String, Number, parseInt, parseFloat, isNaN,
    globalShowSharedModal: (opts) => { captured.bodyHtml = opts && opts.bodyHtml; },
    __elements: elements,
    __captured: captured,
  };
  sandbox.window = sandbox; // bare `window` refs resolve to the sandbox itself
  sandbox.globalThis = sandbox;
  return vm.createContext(sandbox);
}

function runAll(ctx) {
  vm.runInContext(LS_SCRIPT[1], ctx); // defines computeLifetimeStats + globalOpenLifetimeStatsModal
  vm.runInContext(extractFunction(DASH_SRC, 'globalRefreshDashboardExtras'), ctx);
}

// ── 1. DashboardController tooltip ──────────────────────────────────────────
{
  const ctx = buildSandbox();
  runAll(ctx);
  vm.runInContext('globalRefreshDashboardExtras();', ctx);
  const tooltip = ctx.__elements['mgmt-stats-tooltip-inner'].innerHTML;
  assert(tooltip.length > 0, 'tooltip was rendered');
  assert(!/<img|<script|<svg|alert(3)|onerror=|onload=/.test(
    tooltip.replace(/&lt;[^>]*?&gt;/g, '')
  ), 'tooltip carries no raw user markup (got: ' + tooltip.slice(0, 160) + ')');
  assert(tooltip.includes('&lt;svg') && tooltip.includes('&lt;script'),
    'tooltip activity + location names are entity-escaped');
  assert(tooltip.includes('Lifetime Performance'),
    'tooltip structure rendered (section headers intact)');
  const label = ctx.__elements['mgmt-stats-label'];
  assert(label.innerHTML === '' && label.textContent.includes('trips'),
    'stats label written via textContent (innerHTML untouched)');
}

// ── 2. LifetimeStats modal ──────────────────────────────────────────────────
{
  const ctx = buildSandbox();
  runAll(ctx);
  vm.runInContext('globalOpenLifetimeStatsModal(null);', ctx);
  const body = ctx.__captured.bodyHtml || '';
  assert(body.length > 0, 'modal body was built');
  assert(!/<img|<script|<svg|alert(3)|onerror=|onload=/.test(
    body.replace(/&lt;[^>]*?&gt;/g, '')
  ), 'modal carries no raw user markup (got: ' + body.slice(0, 160) + ')');
  assert(body.includes('&lt;img') && body.includes('&lt;svg') && body.includes('&lt;script'),
    'modal trip title, activity and location names are entity-escaped');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('Failures: ' + failures.join(' | ')); process.exit(1); }
