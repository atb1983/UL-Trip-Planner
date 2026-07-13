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
 */

const PREFIX = '🚀';

function bootLog(stage, msg, level) {
  // Defensive: a missing stage would produce `🚀 [] message` which is
  // hard to grep. Fall back to 'BOOT' so every line has a stage token.
  var stageToken = (typeof stage === 'string' && stage.length > 0) ? stage : 'BOOT';
  var line = PREFIX + ' [' + stageToken + '] ' + (msg == null ? '' : String(msg));
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export { bootLog };
export default { bootLog };
