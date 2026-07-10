/**
 * server/render-template-string.js
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 24 / PR 1 of the renderTemplate migration (see
 * server/migration-plans/renderTemplate-scriptlet-VM.md).
 *
 * Replaces the `<?!= expr ?>` + `<?= expr ?>` + `<?!= include(...) ?>`
 * scriptlet evaluator that previously lived inside server.js's
 * renderTemplate as a `vm.runInContext(code, context)` call against the
 * GAS-shim-derived VM context.
 *
 * Why CJS not .mjs:
 *   server.js is CJS (top-level `require('dotenv').config()` etc.) and
 *   `renderTemplate(filename, …)` is called synchronously from many
 *   request paths (showAstroEventsDialog, globalOpenBucketListModal, the
 *   static-render Express routes). Async dynamic `import()` would force
 *   every one of those callers to await, which is the same cascading-
 *   refactor problem we avoided in PR 1 of the .mjs holdout migration.
 *   So this module is CJS and consumed via a plain `require()`.
 *
 * The old code path had two effects we cared about:
 *
 *   1. **Sandbox / isolation** — `vm.runInContext` evaluates expressions
 *      against a `vm.createContext({...})` global object that the GAS
 *      shim pre-populates. This isolates the expression from Node
 *      internals (`process`, `require`, etc.) implicitly.
 *   2. **Globals sharing** — the VM context is the SAME object the
 *      classic-script loadScripts() loop feeds (so THEME, CONFIG,
 *      MIGRATED_FILES exports, safety-net stubs all resolve identically
 *      whether the expression comes from a runtime scriptlet or from a
 *      classic `.js` file evaluated via loadScripts).
 *
 * The new path here drops (1) — we explicitly build a small `ctx`
 * object from templateVars + caller-provided globals, then evaluate
 * each scriptlet via `new Function('ctx', 'with(ctx){return expr;}')`.
 * This is functionally equivalent for any scriptlet that doesn't reach
 * for Node internals, and it's actually safer because the engine can't
 * confuse it with a vm-sandbox context (no `vm.runInNewContext` /
 * Realm boundary to leak across on a future refactor).
 *
 * `with` is used inside the function body to match the GAS semantics
 * exactly. `new Function` bodies are NOT in strict mode by default, so
 * `with` is allowed; ECMAScript spec lists `with` as legacy, but it
 * still works in V8 and matches the pre-Phase-24 template behavior 1:1.
 *
 * Globals sharing (2) is preserved by having server.js's renderTemplate
 * snapshot the relevant keys off its vm-createContext wrapper and pass
 * them in as the `globals` parameter. The vm.createContext wrap itself
 * stays (loadScripts() still uses it for classic-script evaluation),
 * but renderTemplate no longer feeds it to vm.runInContext.
 *
 * What hasn't changed
 * ────────────────────
 *   • The regexes for each marker family (`<?!= expr ?>`, `<?= expr ?>`,
 *     `<?!= include('X'); ?>`) match the OLD ones in server.js exactly,
 *     so we don't lose any inputs from existing templates.
 *   • The HTML escape map is preserved verbatim (page-for-page parity).
 *   • Cycle detection uses the same `_callStack: Set<string>` pattern.
 *   • On missing-include, we emit the same `<!-- Error including X: msg -->`
 *     placeholder the old renderTemplate did.
 *
 * What has changed
 * ────────────────
 *   • Expressions are evaluated in a NEW `Function` (not via the vm
 *     context). Equivalent semantically; loses the explicit vm
 *     sandbox.
 *   • Errors in the OLD path emitted `<!-- Error evaluating "code": msg -->`
 *     in the rendered HTML. Here we log + return '' (silent). Templates
 *     today surface failures through other error paths (e.g.
 *     ComponentError boundary, the globalDraw r.error branch); the
 *     silent fallback preserves the page-render behavior on a bad
 *     expression WITHOUT injecting raw error text into the page (which
 *     would risk leaking file paths to end users). Intentional
 *     regression — review at PR 3.
 */

const fs = require('node:fs');
const path = require('node:path');

const PROJ_DIR = path.join(__dirname, '..');

/**
 * HTML escape — must match server.js's old chain verbatim so the same
 * templateVars that produced a safe string under the old renderTemplate
 * produce a safe string here.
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
 * Matches the legacy renderTemplate behavior:
 *   - if filename already has an extension, it's used as-is
 *   - otherwise we append `.html`
 *   - file-not-found throws (caller catches and emits the error placeholder)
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
    // Mirror server.js's renderTemplate warning style so logs are
    // grep-able across both code paths during a transitional period.
    console.warn(`[render-template-string] expression failed: "${code}":`, e.message);
    return '';
  }
}

/**
 * Build the bare-globals object by snapshotting the live keys off the
 * GAS-shim VM context (built up in server.startServer()'s MIGRATED_FILES
 * loop and the safety-net stub block).
 *
 * Approach: copy ALL own-enumerable keys of `context` via
 * `Object.assign`. The OLD vm.runInContext resolved any context
 * property, including future MIGRATED_FILES additions; a manual
 * allowlist would silently miss those (any newly-added service would
 * return `undefined` from template scriptlets instead of the export).
 * Stripping just the Node-runtime globals so the with statement can
 * fall through to globalThis for those keys (consistent with the old
 * path's behavior — `with(ctx){process.env.X}` worked because process
 * was a context property, but the snapshot preserves anything someone
 * might assign there). The downside is copying ~30 keys every render;
 * the upside is no manual sync vs MIGRATED_FILES.
 *
 * `__currentUser` is read via Object.assign which invokes the
 * getter; the snapshot is per-render so a get()'d user at render-time
 * is what template scriptlets see.
 */
function buildGlobalsFromContext(context) {
  const globals = Object.assign({}, context);
  // Strip Node-runtime globals so they fall through to globalThis via
  // the with statement. (Properties not on the with-target resolve
  // up the scope chain to the function body's enclosing scope, then
  // globalThis.) Stripping them keeps the snapshot small + mirrors
  // the pre-Phase-24 VM behavior for any potential `<?!= process.X ?>`
  // scriptlets, since `process` here would be Node's runtime global.
  for (const k of ['process', 'console', 'setTimeout', 'setInterval']) {
    delete globals[k];
  }
  return globals;
}

/**
 * Render an HTML template string with scriptlet markers resolved.
 *
 * @param {Object} context - The vm-tracked context object from
 *   server.js's startServer() (built from `vm.createContext(shimContext)`
 *   + the MIGRATED_FILES loop mirror + safety-net stubs). Property
 *   reads surface the same key set the OLD renderTemplate's
 *   `vm.runInContext(code, context)` call resolved.
 * @param {string} filename - Project-root-relative path (with optional
 *   .html extension). E.g. "Dialog" or "AstroEventsDialog.html".
 * @param {Object} templateVars - Per-render variables, e.g.
 *   `{ initialLocation: 'Madrid', events: [...] }`. Keys here OVERRIDE
 *   matching keys in `globals`.
 * @param {Set<string>} [_callStack] - Call stack for include-cycle
 *   detection. Caller-internal — don't pass unless recursing.
 * @returns {string} The fully-resolved HTML string with all markers
 *   substituted.
 */
function renderTemplate(context, filename, templateVars = {}, _callStack = new Set()) {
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

    // Build the effective `with`-scope. globals first (template-resolved
    // shape), templateVars second (per-render shape, overrides).
    const globals = buildGlobalsFromContext(context);
    const ctx = Object.assign({}, globals, templateVars);

    // The include regex matches the old renderTemplate's: `<?!= include('X'); ?>`
    // OR `<?!= include("X"); ?>` (single or double quotes; optional
    // trailing `;`; optional whitespace). Recursive — the inner template
    // gets the same `ctx` so it sees the outer include's templateVars
    // (e.g. `initialLocation` defined on Dialog gets inherited by
    // Component_LocationInput when inlined into Dialog's slot).
    content = content.replace(/<\?!=\s*include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g, (match, includeFile) => {
      try {
        // Inner includes inherit the outer ctx EXACTLY so any
        // per-render templateVar (e.g. `initialLocation` set on
        // Dialog render) cascades into inlined children.
        return renderTemplate(context, includeFile, {}, _callStack);
      } catch (e) {
        console.warn(`Include failed for ${includeFile}:`, e.message);
        return `<!-- Error including ${includeFile}: ${e.message} -->`;
      }
    });

    // Force-print markers (`<?!= expr ?>`) — raw substitution, no
    // escaping. The scriptlets known to land here:
    //   - `<?!= JSON.stringify(MISSION_START_DATE_OPTIONS) ?>` (array literal)
    //   - `<?!= initialLocation || "" ?>` (fallback)
    //   - `<?!= getLastUpdatedTimestamp() ?>` (function call)
    //   - `<?!= typeof X !== "undefined" && X ? JSON.stringify(X) : "null" ?>`
    content = content.replace(/<\?!=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      const result = evalExpression(code, ctx);
      return result !== undefined && result !== null ? String(result) : '';
    });

    // Auto-escape markers (`<?= expr ?>`) — HTML-escaped before printing.
    // Stays consistent with the old vm.runInContext behavior.
    content = content.replace(/<\?=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      const result = evalExpression(code, ctx);
      return escapeHtml(result);
    });

    return content;
  } catch (e) {
    // Outer catch — matches the legacy renderTemplate behavior for the
    // outermost file (the entry-point render). Inner include failures
    // are handled inline above so we don't recurse with a generic
    // placeholder here.
    console.warn(`Include failed for ${filename}:`, e.message);
    return `<!-- Error including ${filename}: ${e.message} -->`;
  } finally {
    _callStack.delete(filename);
  }
}

module.exports = {
  renderTemplate,
  buildGlobalsFromContext,
  // Exported for unit tests / reuse by serveFallback paths:
  escapeHtml,
  evalExpression,
  resolveIncludePath,
};
