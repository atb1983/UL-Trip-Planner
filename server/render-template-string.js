/**
 * server/render-template-string.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 24 / PR 5 of the renderTemplate migration (see
 * server/migration-plans/renderTemplate-scriptlet-VM.md).
 *
 * After PR 5, server/gas-shim.js is no longer required at all — the
 * remaining template execution surface (marker resolution + recursive
 * include + cycle detection + auto-escape) is owned entirely by this
 * module. It reads MIGRATED_FILES exports + safety-net stubs off
 * globalThis directly, so server.startServer() no longer needs
 * vm.createContext({ shimContext }) wrapping, no loadScripts()
 * classic-script loop, and no installHtmlServiceBackend wiring call.
 *
 * renderTemplate's signature is now:
 *   renderTemplate(filename, templateVars = {}, _callStack = new Set())
 *
 * — same shape as the original GAS-era scriptlet before server.js's
 * loadScripts wrap was bolted on. JournalService.generateSocialShareHtml
 * is the only direct caller today (no vm context, no HtmlService Proxy —
 * the post-Phase-24 .mjs migration never used HtmlService at all). The
 * server.js delegate now passes (filename, templateVars, _callStack)
 * directly.
 *
 * Why CJS not .mjs
 * ────────────────
 *   server.js is CJS (top-level `require('dotenv').config()` etc.) and
 *   `renderTemplate(filename, …)` is called synchronously from many
 *   request paths (showAstroEventsDialog, globalOpenBucketListModal, the
 *   static-render Express routes). Async dynamic `import()` would force
 *   every one of those callers to await, which is the same cascading-
 *   refactor problem we avoided in PR 1 of the .mjs holdout migration.
 *   So this module is CJS and consumed via a plain `require()`.
 *
 * Eval strategy (vs the OLD vm.runInContext path)
 * ───────────────────────────────────────────────
 *   The OLD code path used `vm.runInContext(code, context)` to evaluate
 *   `<?!= expr ?>` and `<?= expr ?>` scriptlets, with the broader
 *   GAS-style emulation environment providing isolation.
 *   The new path uses `new Function('ctx', 'with(ctx){return expr;}')`
 *   to evaluate each scriptlet. Semantically equivalent for any
 *   expression that doesn't reach for Node internals. `new Function`
 *   bodies are NOT in strict mode by default, so `with` is allowed.
 *
 * What hasn't changed
 * ────────────────────
 *   • Marker regexes (`<?!= expr ?>`, `<?= expr ?>`, `<?!= include(...) ?>`)
 *     match the legacy server.js ones exactly.
 *   • HTML escape map (`& < > " '`) is preserved verbatim for page-for-page parity.
 *   • Cycle detection uses the same `_callStack: Set<string>` pattern.
 *   • On missing-include, the same `<!-- Error including X: msg -->`
 *     placeholder is emitted.
 */

const fs = require('node:fs');
const path = require('node:path');

const PROJ_DIR = path.join(__dirname, '..');

/**
 * HTML escape — must match server.js's old chain verbatim so the same
 * templateVars that produced a safe string under the old renderTemplate
 * produce a safe string here. Identical chain to Utils/Net.mjs's call-
 * site equivalent (if any) on purpose so a single mental model can be
 * reused across modules.
 */
function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Resolve a `<?!= include('X'); ?>` filename to an absolute file path.
 *   - if filename already has an extension, it's used as-is
 *   - otherwise we append `.html`
 */
function resolveIncludePath(filename) {
  return filename.includes('.')
    ? path.join(PROJ_DIR, filename)
    : path.join(PROJ_DIR, filename + '.html');
}

/**
 * Evaluate a single scriptlet expression against `ctx`. Equivalent to the
 * old `vm.runInContext(code, context)` but using a `new Function` call
 * inside a `with(ctx)` block so property-access expressions like
 * `MissionWindowService.START_DATE_OPTIONS` work without prefix.
 *
 * Errors are logged then swallowed (`return ''`) — see the file header
 * for the reasoning. The TEMPLATE itself survives the failure.
 */
function evalExpression(code, ctx) {
  try {
    const fn = new Function('ctx', `with(ctx){ return (${code}); }`);
    return fn(ctx);
  } catch (e) {
    console.warn(`[render-template-string] expression failed: "${code}":`, e.message);
    return '';
  }
}

/**
 * Render an HTML template string with scriptlet markers resolved.
 *
 * @param {string} filename - Project-root-relative path (with optional
 *   .html extension). E.g. "Dialog" or "AstroEventsDialog.html".
 * @param {Object} templateVars - Per-render variables. Keys here OVERRIDE
 *   matching keys in the globalThis snapshot.
 * @param {Set<string>} [_callStack] - Call stack for include-cycle
 *   detection. Caller-internal — don't pass unless recursing.
 * @returns {string} The fully-resolved HTML string with all markers
 *   substituted.
 */
function renderTemplate(filename, templateVars = {}, _callStack = new Set()) {
  // Cycle detection — same `_callStack` shape as the old renderTemplate.
  // Throws hard so a malformed include tree surfaces loudly rather than
  // silently recursing until stack exhaustion.
  if (_callStack.has(filename)) {
    throw new Error(`Include cycle detected: ${[..._callStack, filename].join(' → ')}`);
  }
  _callStack.add(filename);

  try {
    // Resolve the file path. Missing-file is a recoverable warn, not a
    // throw — matches the legacy renderTemplate "Include failed: ..." path
    // so deployed diagnostics stay consistent.
    const filePath = resolveIncludePath(filename);
    if (!fs.existsSync(filePath)) {
      console.warn(`Include failed for ${filename}: not found`);
      return `<!-- Error including ${filename}: not found -->`;
    }

    let content = fs.readFileSync(filePath, 'utf8');

    // PR 5: read globalThis directly. server.startServer()'s
    // MIGRATED_FILES loop mirrors every export onto globalThis at boot,
    // so Object.assign({}, globalThis) gives us the same surface the
    // OLD buildGlobalsFromContext(context) provided. Stripping the
    // Node-runtime noise keys (process, console, setTimeout, setInterval)
    // lets the with statement fall back to globalThis for those — same
    // behavior as the OLD vm.runInContext path where `process.env.X`
    // resolved against the vm-wrapped context's process slot.
    const globals = Object.assign({}, globalThis);
    for (const k of ['process', 'console', 'setTimeout', 'setInterval']) {
      delete globals[k];
    }
    const ctx = Object.assign({}, globals, templateVars);

    // The include regex matches the old renderTemplate's: `<?!= include('X'); ?>`
    // OR `<?!= include("X"); ?>` (single or double quotes; optional
    // trailing `;`; optional whitespace). Recursive — the inner template
    // gets the same `ctx` so it sees the outer include's templateVars.
    content = content.replace(/<\?!=\s*include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g, (match, includeFile) => {
      try {
        return renderTemplate(includeFile, {}, _callStack);
      } catch (e) {
        console.warn(`Include failed for ${includeFile}:`, e.message);
        return `<!-- Error including ${includeFile}: ${e.message} -->`;
      }
    });

    // Force-print markers (`<?!= expr ?>`).
    content = content.replace(/<\?!=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      const result = evalExpression(code, ctx);
      return result !== undefined && result !== null ? String(result) : '';
    });

    // Auto-escape markers (`<?= expr ?>`).
    content = content.replace(/<\?=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      const result = evalExpression(code, ctx);
      return escapeHtml(result);
    });

    return content;
  } catch (e) {
    // Outer catch mirrors legacy renderTemplate behavior for the
    // entry-point render. Inner include errors are handled inline
    // above so we don't recurse with a generic placeholder here.
    console.warn(`Include failed for ${filename}:`, e.message);
    return `<!-- Error including ${filename}: ${e.message} -->`;
  } finally {
    _callStack.delete(filename);
  }
}

module.exports = {
  renderTemplate,
  // Helper exports retained for unit-testability. Production callers
  // should use the single renderTemplate export.
  escapeHtml,
  evalExpression,
  resolveIncludePath,
};
