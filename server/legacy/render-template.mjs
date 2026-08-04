/**
 * server/legacy/render-template.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * LEGACY BOUNDARY — the GAS-style scriptlet evaluator. Moved under
 * server/legacy/ in PR-R1.4 (safe template/config parsing) to make its
 * compatibility status explicit. Do not expand its surface.
 *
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

import { escapeIncludeDirectivesInComments, stripEsmKeywords } from './template-strip-helpers.mjs';

const PROJ_DIR = path.join(import.meta.dirname, '..', '..');

/**
 * PR-R1.4 expression guard.
 *
 * Scriptlet expressions are evaluated with `new Function`, so this module
 * is the one remaining dynamic-code-evaluation boundary in the server.
 * The expressions themselves come from trusted template SOURCE files
 * under `src/` (see the trust-boundary note in renderTemplate), never
 * from request bodies — but this deny-list guard keeps that property
 * true even if a templateVars value or a future refactor ever lets an
 * attacker influence the expression text.
 *
 * The guard rejects access to Node/runtime internals, statement
 * separators, template literals, and constructor calls. Every expression
 * the current templates use is an identifier chain, a `||` fallback, a
 * `typeof X !== 'undefined' && X ? ... : ...` ternary, or a plain
 * `JSON.stringify(...)` call, so none of these patterns collide with the
 * deny-list (verified by server/render-template.tests.js).
 *
 * Strictness note: the patterns are substring scans, so a STRING LITERAL
 * that merely contains a denied word (e.g. `'this'`, or text with a `;`)
 * is also rejected. No current scriptlet does this, and rejection is
 * fail-safe (warn + empty output), so tightening later is unnecessary.
 */
const EXPRESSION_GUARD = {
  maxLength: 2000,
  forbidden: [
    /\brequire\s*\(/,
    /\bimport\s*\(/,
    /\bprocess\b/,
    /\bglobalThis\b/,
    /\bglobal\b/,
    /\bwindow\b/,
    /\bdocument\b/,
    /\beval\b/,
    /\bFunction\b/,
    /\bconstructor\b/,
    /\bprototype\b/,
    /\b__proto__\b/,
    /\bthis\b/,
    /;/,
    /`/,
    /=>/,
    /\bnew\s+[A-Za-z_$]/,
  ],
};

/**
 * PR-R1.4 measurable-usage counter. Exported via getRenderTemplateStats()
 * so the legacy evaluator's activity (and any guard rejections) can be
 * observed in tests and operational tooling instead of being invisible.
 */
const __usage = { evaluations: 0, rejected: 0, lastRejectedCode: null };

/**
 * Reject expression text that must never reach `new Function`.
 * @throws {Error} with a stable message when the expression is unsafe.
 */
function assertSafeExpression(code) {
  if (typeof code !== 'string' || code.length === 0) {
    throw new Error('scriptlet expression must be a non-empty string');
  }
  if (code.length > EXPRESSION_GUARD.maxLength) {
    throw new Error(`scriptlet expression exceeds ${EXPRESSION_GUARD.maxLength} characters`);
  }
  for (const pattern of EXPRESSION_GUARD.forbidden) {
    if (pattern.test(code)) {
      throw new Error(`scriptlet expression contains a forbidden pattern (${pattern})`);
    }
  }
}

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
 * PR-R1.4: the expression must pass `assertSafeExpression` first (the
 * deny-list guard above). Rejected expressions are counted in `__usage`
 * and logged, then swallowed (`return ''`) exactly like evaluation
 * errors, so a hostile expression cannot execute NOR break the render.
 *
 * Errors are logged then swallowed (`return ''`) — see the file header
 * for the reasoning. The TEMPLATE itself survives the failure.
 */
function evalExpression(code, ctx) {
  try {
    assertSafeExpression(code);
  } catch (e) {
    __usage.rejected += 1;
    __usage.lastRejectedCode = code;
    console.warn(`[render-template] expression rejected by guard: "${code}":`, e.message);
    return '';
  }
  __usage.evaluations += 1;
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
 * Scan `content` for includes inside `<script type="module">` blocks.
 * Returns a Set of include filenames (e.g. "src/services/ConnectionMonitor.mjs")
 * that should have their ESM keywords PRESERVED rather than stripped.
 *
 * This is necessary because the GAS-style include pipeline historically
 * assumed all `.mjs` includes land in classic (non-module) `<script>` blocks
 * and stripped `export`/`import` keywords. But the shell has a
 * `<script type="module">` block that includes several `.mjs` files where
 * `export` is valid and required. Stripping them produces `default Foo;`
 * which is a syntax error ("expected expression, got keyword 'default'").
 */
function findModuleContextIncludes(content) {
  const moduleFiles = new Set();
  // Match includes inside a <script type="module"> block
  // Strategy: find script open/close tags and track whether type=module
  const scriptOpenRe = /<script\b([^>]*)>/gi;
  const includeRe = /<\?!=\s*include\(\s*['"]([^'"]+)['"]\s*\);?\s*\?>/g;
  let inModuleBlock = false;
  let lastIndex = 0;
  let match;

  while ((match = scriptOpenRe.exec(content)) !== null) {
    const attrs = match[1] || '';
    const isModule = /\btype\s*=\s*["']module["']/i.test(attrs);
    if (isModule) {
      inModuleBlock = true;
      // Collect all includes between this <script type="module"> and the next </script>
      const closeTagIndex = content.indexOf('</script>', scriptOpenRe.lastIndex);
      if (closeTagIndex !== -1) {
        const blockContent = content.slice(scriptOpenRe.lastIndex, closeTagIndex);
        let incMatch;
        while ((incMatch = includeRe.exec(blockContent)) !== null) {
          moduleFiles.add(incMatch[1]);
        }
        scriptOpenRe.lastIndex = closeTagIndex + 9; // skip past </script>
        inModuleBlock = false;
      }
    }
  }

  return moduleFiles;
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
 * @param {Set<string>} [moduleContextFiles] - Set of include filenames
 *   that are inside a `<script type="module">` block and should NOT have
 *   their ESM keywords stripped. Auto-detected for the top-level template;
 *   pass through for recursive includes.
 * @returns {string} The fully-resolved HTML string with all markers
 *   substituted.
 *
 * TRUST BOUNDARY (PR-R1.4):
 *   • SCRIPTLET EXPRESSIONS (`<?!= expr ?>` / `<?= expr ?>`) come from
 *     template SOURCE files under `src/` — trusted, developer-authored,
 *     build-time/render-time static data. They are NEVER derived from
 *     request input. The deny-list guard above is defense-in-depth for
 *     this invariant.
 *   • `templateVars` are constructed server-side at each render site in
 *     server.js (DialogSavedLocation, AstroEventsDialog, LunarPhaseDialog)
 *     and in JournalService (SocialShareCard) from validated server data
 *     — DB records, provider responses, server-computed flags. Values
 *     that ultimately contain request-echoed content (e.g. a saved
 *     location name rendered through `<?= ?>`) are auto-escaped at the
 *     marker; raw `<?!= ?>` output is reserved for server-constructed
 *     markup (e.g. `tagsHtml`).
 *   • server.js's thin delegate calls this module WITHOUT the `globals`
 *     parameter, so `ctx` contains only the per-render `templateVars`
 *     plus runtime globals the engine resolves naturally (`JSON`, etc.)
 *     — no GAS-shim VM globals leak into expressions.
 */
export function renderTemplate(filename, templateVars = {}, _callStack = new Set(), globals = null, moduleContextFiles = null) {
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

    // Detect which includes in this template are inside `<script type="module">`
    // blocks. These files need their ESM keywords PRESERVED (not stripped).
    // For the top-level entry point, detect from the content itself. For
    // recursive includes, `moduleContextFiles` is passed down from the parent.
    if (moduleContextFiles === null) {
      moduleContextFiles = findModuleContextIncludes(content);
    }

    // `.mjs` includes land inside classic (non-module) `<script>` blocks in
    // the GAS-style include pipeline, so ESM keywords must be stripped —
    // exactly what server/build-legacy-pipeline.js does for `.mjs`
    // includes (stripEsmKeywords). Without this, the dev/runtime render
    // path served `export default …` verbatim and the browser threw
    // "expected expression, got keyword 'default'" on every classic-script
    // include (e.g. src/services/ConnectionMonitor.mjs). Idempotent for
    // the build path: the build strips again and finds nothing left.
    //
    // EXCEPTION: `.mjs` files included inside `<script type="module">` blocks
    // (e.g. src/services/ConnectionMonitor.mjs in the shell) must keep their
    // `export` keywords — they are valid ESM. Stripping them produces invalid
    // syntax (`default ConnectionMonitor;` instead of `export default ConnectionMonitor;`).
    //
    // HOWEVER: `import` lines are ALWAYS stripped, even for module-context
    // files. Some files in the module block (e.g. AstroEventsService.mjs)
    // have Node.js-specific imports (`import { execFileSync } from 'child_process'`)
    // that would crash the browser if preserved. `import` lines from local
    // modules are also stripped because the GAS include pipeline resolves
    // dependencies at build time, not at runtime via ESM imports.
    if (filename.toLowerCase().endsWith('.mjs')) {
      if (moduleContextFiles.has(filename)) {
        // Module-context: strip ONLY import lines, keep export keywords
        content = content.split('\n').filter(line => !/^\s*import\b/.test(line)).join('\n');
      } else {
        // Classic-context: strip both import AND export
        content = stripEsmKeywords(content);
      }
    }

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
        // Pass moduleContextFiles down so recursive includes know which files
        // are in a module context (the parent's scan covers all includes in
        // its content, including nested ones referenced by child templates).
        return renderTemplate(includeFile, {}, _callStack, ctx, moduleContextFiles);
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

/**
 * PR-R1.4 measurable-usage surface. Returns a snapshot of how many
 * scriptlet expressions were evaluated and how many were rejected by the
 * guard since the module was loaded.
 */
export function getRenderTemplateStats() {
  return { ...__usage };
}

// evalExpression is exported as a test seam only (server/render-template
// .tests.js pins the guard contract). Application code calls renderTemplate.
export { evalExpression };
