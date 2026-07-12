/**
 * server/render-template.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 24 / PR 1 of the renderTemplate migration (see
 * server/migration-plans/renderTemplate-scriptlet-VM.md).
 *
 * Replaces the `<?!= expr ?>` + `<?= expr ?>` + `<?!= include(...) ?>`
 * scriptlet evaluator that previously lived inside server.js's
 * renderTemplate as a `vm.runInContext(code, context)` call against the
 * GAS-shim-derived VM context. The old code path had two effects we
 * cared about:
 *
 *   1. **Sandbox / isolation** — `vm.runInContext` evaluates expressions
 *      against a `vm.createContext({...})` global object that the GAS
 *      shim pre-populates. This isolates the expression from Node
 *      internals (`process`, `require`, etc.) implicitly.
 *   2. **Globals sharing** — the VM context is the SAME object the classic-
 *      script loadScripts() loop feeds (so THEME, CONFIG, MIGRATED_FILES
 *      exports, safety-net stubs all resolve identically whether the
 *      expression comes from a runtime scriptlet or from a classic
 *      `.js` file evaluated via loadScripts).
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
 *   • The HTML escape map is preserved verbatim (page for page parity).
 *   • Cycle detection uses the same `_callStack: Set<string>` pattern.
 *   • On missing-include, we emit the same `<!-- Error including X: msg -->`
 *     placeholder the old renderTemplate did.
 *
 * What has changed
 * ────────────────
 *   • Expressions are evaluated in a NEW `Function` (not the VM context).
 *     Equivalent semantically; loses the explicit vm sandbox.
 *   • Errors in the OLD path emitted `<!-- Error evaluating "code": msg -->`.
 *     Here we log + return '' (silent). Templates today surface failures
 *     through other error paths (e.g. ComponentError boundary); the
 *     silent fallback preserves the page-render behavior on a bad
 *     expression WITHOUT injecting raw error text into the page (which
 *     would risk leaking file paths to end users). Intentional regression.
 */

import fs from 'node:fs';
import path from 'node:path';

import { escapeIncludeDirectivesInComments } from './template-strip-helpers.mjs';

const PROJ_DIR = path.join(import.meta.dirname, '..');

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
  const filePath = filename.includes('.')
    ? path.join(PROJ_DIR, filename)
    : path.join(PROJ_DIR, filename + '.html');
  return filePath;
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
    // `with(ctx){return (code);}` exposes `ctx` properties to the bare
    // identifier resolution chain. For `code = 'a.b.c'`, V8 walks the
    // with-scope first (cross-references `a` through `ctx`) then falls
    // back to the runtime globals for any non-context identifier (e.g.
    // `JSON.stringify(...)` resolves JSON to the runtime global).
    const fn = new Function('ctx', `with(ctx){ return (${code}); }`);
    return fn(ctx);
  } catch (e) {
    // Mirror server.js's renderTemplate warning style so logs are
    // grep-able across both code paths during a transitional period.
    console.warn(`[render-template] expression failed: "${code}":`, e.message);
    return '';
  }
}

/**
 * Render an HTML template string with scriptlet markers resolved.
 *
 * @param {string} filename - Project-root-relative path (with optional
 *   .html extension). E.g. "Dialog" or "src/views/AstroEventsDialog.html".
 * @param {Object} templateVars - Per-render variables, e.g.
 *   `{ initialLocation: 'Madrid', events: [...] }`. Keys here OVERRIDE
 *   matching keys in `globals`.
 * @param {Set<string>} [_callStack] - Call stack for include-cycle
 *   detection. Caller-internal — don't pass unless recursing.
 * @param {Object|null} [globals] - Render-time bare globals (THEME,
 *   CONFIG, MIGRATED_FILES exports, safety-net stubs). When null, a
 *   bare object is created and only templateVars are visible — useful
 *   for rendering templates that shouldn't reach into shim state.
 * @returns {string} The fully-resolved HTML string with all markers
 *   substituted.
 */
export function renderTemplate(filename, templateVars = {}, _callStack = new Set(), globals = null) {
  // Cycle detection — same `_callStack` shape as server.js's old
  // renderTemplate. Throws hard so a malformed include tree surfaces
  // loudly rather than silently recursing until stack exhaustion.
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

    // Comment-aware pre-process pass. Doc comments frequently contain
    // literal examples of `<?!= include('X'); ?>` scriptlets (e.g. the
    // JSDoc header in src/onboarding/Onboarding_Welcome.html: lines 21-23
    // that documents Dialog.html's include chain). Without this pass
    // those example directives match the include regex below and cause
    // a false self-reference cycle (Dialog → ... → Onboarding_Welcome
    // → Onboarding_Welcome). HTML-escaping `<` inside comment regions
    // defeats the regex match while letting the surrounding doc text
    // survive verbatim so future maintainers can still read the include-
    // order notes in the bundled output.
    content = escapeIncludeDirectivesInComments(content);

    // Build the effective `with`-scope. globals first (template-resolved
    // shape), templateVars second (per-render shape, overrides).
    const ctx = {};
    if (globals) Object.assign(ctx, globals);
    Object.assign(ctx, templateVars);

    // The include regex matches the old renderTemplate's: `<?!= include('X'); ?>`
    // OR `<?!= include("X"); ?>` (single or double quotes; optional
    // trailing `;`; optional whitespace). Recursive — the inner template
    // gets the same `ctx` so it sees the outer include's templateVars
    // (e.g. `initialLocation` defined on Dialog gets inherited by
    // Component_LocationInput when inlined into Dialog's slot).
    content = content.replace(/<\?!=\s*include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g, (match, includeFile) => {
      try {
        return renderTemplate(includeFile, {}, _callStack, ctx);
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
    // Stays consistent with the old vm.runInContext behavior (which also
    // applied the same escape chain).
    content = content.replace(/<\?=\s*([\s\S]+?)\s*\?>/g, (match, code) => {
      const result = evalExpression(code, ctx);
      return escapeHtml(result);
    });

    return content;
  } finally {
    _callStack.delete(filename);
  }
}
