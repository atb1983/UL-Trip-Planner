/**
 * src/utils/BootLog.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 129 PR-N — Unified Boot-Log Helper.
 *
 * Single source of truth for the icon-prefixed boot lines that surface
 * major lifecycle events on the Node console (server boot, MongoDB
 * connect, cache init, auth, listening, etc.) AND the browser console
 * (page load, config, core globals, i18n, storage diagnostic, etc.).
 *
 * Format: `<icon> [<STAGE>] <message>`
 *   - The icon provides at-a-glance visual scanning.
 *   - The bracketed stage provides a stable grep-able token.
 *   - The message is a free-form short description.
 *
 * Icon legend (canonical, do not change without updating the comment
 * in src/views/index-shell.html's inline mirror too):
 *
 *   🚀 [BOOT]    — general boot / startup events (page load, server start)
 *   🗄️ [DB]      — MongoDB connection + ping
 *   💾 [CACHE]   — TTL cache init / hit / miss (GearRepository)
 *   🛂 [AUTH]    — authentication (passport, captcha, login flows)
 *   ⚙️ [CONFIG]  — configuration loading (env, .env, JSON5 SOTs)
 *   📦 [STORAGE] — localStorage / the custom `Storage` namespace
 *   🖥️ [CORE]    — client-side core globals
 *   🔧 [PLUGIN]  — plugin key availability
 *
 * Browser mirror: the inline classic <script> at the top of
 * src/views/index-shell.html <head> defines the same `bootLog` function
 * synchronously and exposes it as `window.__bootLog`. That mirror is
 * required because ESM modules load asynchronously — DOMContentLoaded
 * handlers and classic scripts need the function available immediately.
 *
 * Server usage:
 *
 *   const { bootLog } = require('../src/utils/BootLog.mjs');
 *   bootLog('BOOT', 'Trip Dialed server starting...');
 *
 * Browser usage:
 *
 *   window.__bootLog('CONFIG', 'Loaded APP_CONSTANTS, MAP_CONFIG');
 *
 * The browser mirror intentionally duplicates the body so the two
 * surfaces can be reasoned about independently; any drift would be
 * spotted immediately because the icon would differ.
 *
 * Levels: 'log' (default) → console.log, 'warn' → console.warn,
 * 'error' → console.error. Errors always paint red; warnings always
 * paint yellow; log entries use the default DevTools color so a stage
 * boundary (e.g. "Server listening") stands out against a sea of
 * routine init logs.
 *
 * ── Which build is this tab? ─────────────────────────────────────────────
 * `window.__buildReport()` answers the question a stale-module report turns
 * on, and it exists because of one specific failure: **an ES module is never
 * re-fetched in an open page.** A tab open across a build keeps the code it
 * started with — no amount of rebuilding changes it, and nothing in the running
 * app could say so, so "are you on the latest build?" was unanswerable from the
 * tab and cost two measurement rounds to diagnose.
 *
 * The build injects `window.__BUILD_STAMP` into every full-document bundle: a
 * content hash over the sources the build serves (`scripts/build-stamp.mjs`).
 * NOT a clock, and NOT the commit — the commit does not change while a tab
 * keeps running the previous build, and an mtime rule fires on every checkout.
 *
 * The report is explicit about its own absence, which is the whole point: an
 * unstamped document says SO, and names the likely reason, rather than printing
 * a blank that reads like a bug. Compare the id against
 * `node scripts/build-stamp.mjs` in the repo to answer "is this tab current?"
 * without leaving the terminal.
 *
 * TWO entry points with DIFFERENT jobs, because they are called from different
 * places and must not be conflated: `buildReport()` is a PURE getter — paste it
 * in the console as often as you like and it prints nothing — and
 * `buildReportLog()` writes it to the boot log, which is what the boot sequence
 * calls exactly once. A diagnostic that logs every time it is read is a
 * diagnostic people stop running.
 */

const ICON_FOR = {
  BOOT: '🚀',
  DB: '🗄️',
  CACHE: '💾',
  AUTH: '🛂',
  CONFIG: '⚙️',
  STORAGE: '📦',
  CORE: '🖥️',
  PLUGIN: '🔧',
  BUILD: '🏗️',
  SHUTDOWN: '🛑',
  CSV: '📊',
  RPC: '🔌',
  LEGACY: '🧱'
};

function bootLog(stage, msg, level) {
  // Defensive: a missing stage would produce `[] message` which is
  // hard to grep. Fall back to 'BOOT' so every line has a stage token.
  var stageToken = (typeof stage === 'string' && stage.length > 0) ? stage : 'BOOT';
  var icon = ICON_FOR[stageToken] || '🚀';
  var line = icon + ' [' + stageToken + '] ' + (msg == null ? '' : String(msg));
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

// ── The build stamp ────────────────────────────────────────────────────────
// Read, never cached at module scope: the inline mirror executes in <head>
// BEFORE the build's stamp is injected at </head>, so a value captured eagerly
// would be `undefined` forever. Every read goes to the global at call time.

function readBuildStamp() {
  try {
    var s = (typeof window !== 'undefined') ? window.__BUILD_STAMP : null;
    if (!s || typeof s !== 'object' || !s.id) return null;
    return s;
  } catch (_) { return null; }
}

// Is this a Vite dev render? Those carry no stamp by design, so recognising
// one lets the report name the reason instead of leaving the reader to guess.
function isDevDocument() {
  try {
    if (typeof document === 'undefined' || !document.querySelector) return false;
    return !!document.querySelector('script[src*="@vite/client"]');
  } catch (_) { return false; }
}

function buildReport() {
  var stamp = readBuildStamp();
  if (stamp) {
    return 'build  ' + stamp.id
      + (stamp.commit ? '  (commit ' + stamp.commit + ')' : '  (commit unknown)')
      + '  mode ' + (stamp.mode || '?')
      + '\nserved ' + (typeof location !== 'undefined' ? location.href : '?')
      + '\nIs this the current build? Run  node scripts/build-stamp.mjs  in the repo and compare the id.'
      + '\nA tab open across a rebuild keeps the modules it already evaluated — reload to pick up a new build.';
  }
  return 'build  UNKNOWN — this document carries no build stamp.'
    + (isDevDocument() ? ' This is a development render, which is not stamped.' : '')
    + '\nEither it predates the build stamp, or it was served without one. Reload after a rebuild.';
}

function buildReportLog() {
  var text = buildReport();
  // One boot line per physical line, so the report stays greppable with the
  // rest of the boot log instead of arriving as one opaque blob.
  var lines = String(text).split('\n');
  for (var i = 0; i < lines.length; i++) {
    bootLog('BUILD', lines[i]);
  }
  return text;
}

export { bootLog, readBuildStamp, buildReport, buildReportLog };
export default { bootLog, readBuildStamp, buildReport, buildReportLog };
