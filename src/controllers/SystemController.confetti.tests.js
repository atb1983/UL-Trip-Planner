/**
 * SystemController.confetti.tests.js — the confetti burst's accessibility gate.
 *
 * The burst is decorative motion, so a user whose system asks for reduced
 * motion must not get it (AGENTS.md §5.2). The gate lives at the ONE owner of
 * the burst (`globalCreateConfetti`) so every caller — trip start/finish, the
 * completed-tab celebration, preferences previews — inherits it instead of
 * remembering it. A host without `matchMedia` keeps the burst (the gate cannot
 * be evaluated there, and silence would be a behaviour change on a false read).
 *
 * Run: node src/controllers/SystemController.confetti.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'SystemController.html'), 'utf8');
const scriptMatch = SRC.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('SystemController.html has no inline <script> block');
const SCRIPT_SRC = scriptMatch[1].replace(/<\?!= include\('[^']+'\); \?>/g, '');

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.log('  ✗ ' + msg); }
}

/**
 * Loads SystemController in a sandbox whose #confetti-container records the
 * pieces appended to it. `reducedMotion` / `noMatchMedia` model the two host
 * states the gate branches on.
 */
function buildSandbox(opts) {
  opts = opts || {};
  const pieces = [];
  const container = {
    id: 'confetti-container',
    appendChild(piece) { pieces.push(piece); },
  };
  const store = {};
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
  };
  if (!opts.noMatchMedia) {
    win.matchMedia = (query) => ({
      matches: opts.reducedMotion === true && /prefers-reduced-motion/.test(query),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    });
  }
  const doc = {
    readyState: 'complete',
    getElementById: (id) => (id === 'confetti-container' ? container : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({
      id: '', className: '', innerHTML: '', style: { left: '', backgroundColor: '', width: '', height: '', animationDuration: '', animationDelay: '' },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {},
    }),
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  win.document = doc;
  const sandbox = {
    window: win,
    document: doc,
    localStorage: win.localStorage,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_SRC, sandbox);
  return { sandbox, win: sandbox.window, pieces, container };
}

console.log('\nSystemController — confetti respects prefers-reduced-motion');

// ── 1. Reduced motion → no burst ──────────────────────────────────────────
{
  const env = buildSandbox({ reducedMotion: true });
  env.win.globalCreateConfetti();
  assert(env.pieces.length === 0,
    'reduced motion: the burst appends nothing (got ' + env.pieces.length + ' pieces)');
}

// ── 2. The same host WITHOUT the preference → the burst still happens ────
{
  const env = buildSandbox({ reducedMotion: true });
  env.win.matchMedia = () => ({ matches: false, media: '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} });
  env.win.globalCreateConfetti();
  assert(env.pieces.length > 0,
    'the same build fires the burst for a user who did not ask for reduced motion (got '
      + env.pieces.length + ') — so the assertion above measures the gate, not a broken burst');
}

// ── 3. No matchMedia at all → the burst still runs ───────────────────────
{
  const env = buildSandbox({ noMatchMedia: true });
  let threw = false;
  try { env.win.globalCreateConfetti(); } catch (_) { threw = true; }
  assert(!threw, 'a host without matchMedia never throws');
  assert(env.pieces.length > 0, 'and keeps the burst (the preference cannot be read there)');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
process.exit(failed === 0 ? 0 : 1);
