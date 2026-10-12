/**
 * server/template-strip-helpers.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Comment-aware template pre-processors shared by render-template.mjs
 * (newer pipeline) + server/build-legacy-pipeline.js (legacy server.js
 * inline pipeline). Both pipelines need to resolve `<?!= include('X') ?>`
 * scriptlets at build time; both prior implementations ran an unanchored
 * regex over the file raw text WITHOUT knowing whether the next chars were
 * inside a comment. The result: a JSdoc / HTML comment that documents
 * another file's include chain (e.g. the header in
 * src/onboarding/Onboarding_Welcome.html: lines 21–23 listing the include
 * order from Dialog.html) matched the include regex legitimately — and
 * triggered a self-referencing cycle that the safety cap caught with:
 *
 *   [node] Include failed for src/onboarding/Onboarding_Welcome:
 *   Include cycle detected: Dialog → src/onboarding/Onboarding_Welcome
 *                              → src/onboarding/Onboarding_Welcome
 *
 * Fix:
 *   Run a comment-state linear walk that HTML-escapes `<` to `&lt;` when
 *   the cursor is inside ANY comment region. The directive openers
 *   (`<?!=`, `<?=`, `<?!= include(…)`) all start with `<`, so escaping
 *   `<` inside comments defeats the regex match without losing the
 *   surrounding documentation. Real (non-comment) directives pass
 *   through verbatim and resolve normally.
 *
 * What we do NOT do:
 *   • Strip comments outright. The build bundle needs the JSDoc
 *     headers so future maintainers can read the include-order doc
 *     directly out of public/index.html (just with `&lt;` instead of
 *     `<` on the angle-brackets — visually mangle but semantically
 *     readable).
 *   • Track string-literal context (legitimate `"<!--"` inside a
 *     JS string would be misread as a comment opener). The codebase
 *     audit (Phase 6a §2.3) showed no templates using this pattern at
 *     risk; if a future template needs it, the walker would need a
 *     proper parser (e.g. Acorn). Filed for later if it bites.
 *
 * Exported surface:
 *   • escapeIncludeDirectivesInComments(content) — the single pass the
 *     build pipelines need. State machine walks each character once.
 *   • stripHtmlBlockComments / stripJsLineComments — preserved from
 *     build-legacy-pipeline's prior inline helpers so consumers that
 *     genuinely want to DELETE comments (e.g. a future minify pass)
 *     can still reach for them. Not used by the cycle-bug fix.
 */

/**
 * Walk `content` linearly with a small state machine. Copy chars verbatim
 * except when inside a comment region: replace `<` with `&lt;` so the
 * include / force-print / auto-escape regexes can't form a fake marker.
 *
 * Phase 134 PR-N — string-literal & template-literal awareness.
 * The walker now tracks single-quote, double-quote, and backtick-delimited
 * strings so that `//` and `/*` appearing inside URLs or path-like strings
 * (e.g. `https://example.com`, a block-comment-looking string in a template literal)
 * are NOT mistaken for comment openers. Backtick template literals also
 * track dollar-brace depth so nested template literals don't prematurely exit
 * the outer string.
 */
export function escapeIncludeDirectivesInComments(content) {
  let out = '';
  let i = 0;
  // mode ∈ { 'normal', 'html' (<!-- ... -->), 'jsBlock' (/* ... */),
  //          'jsLine' (// ... up to \n),
  //          'singleQuote' ('...'), 'doubleQuote' ("..."), 'template' (`...`) }
  let mode = 'normal';
  // templateExprDepth: tracks `${…}` nesting inside template literals so
  // a backtick inside a nested template literal doesn't close the outer one.
  let templateExprDepth = 0;
  const len = content.length;

  while (i < len) {
    // ── string / template modes: just copy until the closer ──────────
    if (mode === 'singleQuote') {
      if (content[i] === '\\' && i + 1 < len) {
        out += content[i] + content[i + 1];
        i += 2;
        continue;
      }
      if (content[i] === "'") {
        mode = 'normal';
      }
      out += content[i];
      i += 1;
      continue;
    }

    if (mode === 'doubleQuote') {
      if (content[i] === '\\' && i + 1 < len) {
        out += content[i] + content[i + 1];
        i += 2;
        continue;
      }
      if (content[i] === '"') {
        mode = 'normal';
      }
      out += content[i];
      i += 1;
      continue;
    }

    if (mode === 'template') {
      if (content[i] === '\\' && i + 1 < len) {
        out += content[i] + content[i + 1];
        i += 2;
        continue;
      }
      // Track `${…}` depth so a backtick inside a nested expression
      // doesn't close the outer template literal.
      if (content.startsWith('${', i)) {
        templateExprDepth++;
        out += '${';
        i += 2;
        continue;
      }
      if (content[i] === '}' && templateExprDepth > 0) {
        templateExprDepth--;
        out += '}';
        i += 1;
        continue;
      }
      if (content[i] === '`' && templateExprDepth === 0) {
        mode = 'normal';
      }
      out += content[i];
      i += 1;
      continue;
    }

    // ── normal mode: check for comment / string openers ───────────────
    if (mode === 'normal') {
      // HTML comment
      if (content.startsWith('<!--', i)) {
        mode = 'html';
        out += '<!--';
        i += 4;
        continue;
      }
      // JS block comment — skip if inside a string context (handled above)
      if (content.startsWith('/*', i)) {
        mode = 'jsBlock';
        out += '/*';
        i += 2;
        continue;
      }
      // JS line comment
      if (content.startsWith('//', i)) {
        mode = 'jsLine';
        out += '//';
        i += 2;
        continue;
      }
      // String / template literal openers
      if (content[i] === "'") {
        mode = 'singleQuote';
        out += "'";
        i += 1;
        continue;
      }
      if (content[i] === '"') {
        mode = 'doubleQuote';
        out += '"';
        i += 1;
        continue;
      }
      if (content[i] === '`') {
        mode = 'template';
        templateExprDepth = 0;
        out += '`';
        i += 1;
        continue;
      }
      out += content[i];
      i += 1;
      continue;
    }

    // ── comment modes ─────────────────────────────────────────────────
    if (mode === 'html') {
      if (content.startsWith('-->', i)) {
        mode = 'normal';
        out += '-->';
        i += 3;
        continue;
      }
      if (content[i] === '<') {
        out += '&lt;';
        i += 1;
        continue;
      }
      out += content[i];
      i += 1;
      continue;
    }

    if (mode === 'jsBlock') {
      if (content.startsWith('*/', i)) {
        mode = 'normal';
        out += '*/';
        i += 2;
        continue;
      }
      if (content[i] === '<') {
        out += '&lt;';
        i += 1;
        continue;
      }
      out += content[i];
      i += 1;
      continue;
    }

    // mode === 'jsLine'
    if (content[i] === '\n') {
      mode = 'normal';
      out += '\n';
      i += 1;
      continue;
    }
    if (content.startsWith('\r\n', i)) {
      mode = 'normal';
      out += '\r\n';
      i += 2;
      continue;
    }
    if (content[i] === '<') {
      out += '&lt;';
      i += 1;
      continue;
    }
    out += content[i];
    i += 1;
  }

  return out;
}

/**
 * Strip HTML block comments `<!-- ... -->` entirely. Preserved from
 * build-legacy-pipeline.js's prior inline helper so any caller that
 * wants to DELETE comments (e.g. a minify pass) can still use it.
 *
 * Not used by the cycle-bug fix — we WANT the doc comments to survive
 * into the bundle, just with the scriptlet markers inside them mangled.
 */
export function stripHtmlBlockComments(content) {
  let out = '';
  let i = 0;
  while (i < content.length) {
    const openIdx = content.indexOf('<!--', i);
    if (openIdx === -1) {
      out += content.slice(i);
      break;
    }
    out += content.slice(i, openIdx);
    const closeIdx = content.indexOf('-->', openIdx + 4);
    if (closeIdx === -1) break;
    i = closeIdx + 3;
  }
  return out;
}

/**
 * Strip JS line comments (`// … until end of line`). Preserved from
 * build-legacy-pipeline.js's prior inline helper. Same rationale as
 * `stripHtmlBlockComments` above.
 *
 * Note: this helper is regex-based and blind to string contexts. If a
 * URL like `https://example.com/foo` happens to be at the start of a
 * line, the `//` inside it would be stripped. The current call sites
 * in this codebase avoid that pattern; future contributors should be
 * aware.
 */
export function stripJsLineComments(content) {
  return content.split('\n').map(line => {
    const trimmed = line.replace(/^\s*/, '');
    if (trimmed.startsWith('//')) return line.replace(/\/\/.*$/, '');
    return line;
  }).join('\n');
}

/**
 * Strip ESM `import` / `export` keywords from a module so its body can be
 * inlined into a NON-module `<script>` block (the GAS-style include
 * pipeline). Canonical implementation — consumed by BOTH
 * server/build-legacy-pipeline.js (build path) and
 * server/legacy/render-template.mjs (dev/runtime render path) so the two
 * never diverge on `.mjs` includes.
 *
 * Line-based (no nested-block tracking): the codebase's `.mjs` files never
 * nest `export`/`import` inside blocks, strings, or comments at the
 * line-start position, so a simple line-based regex is sufficient. (The
 * previous depth-tracking guard was removed in Phase 137 cleanup — it
 * relied on a naive brace counter that broke on unbalanced braces caused
 * by bulk text removals.)
 */
export function stripEsmKeywords(content) {
  const lines = content.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Drop `import ...` lines entirely
    if (/^\s*import\b/.test(line)) {
      continue;
    }
    // `export default` is the one form that cannot simply lose its keyword.
    //
    // The old branch matched it (it is in the regex below) and stripped only
    // `export `, which turned `export default gearClosetStore;` into
    // `default gearClosetStore;` — not a valid statement in any context. The
    // whole enclosing `<script>` then failed to parse, so every symbol that
    // block was supposed to publish went missing at runtime. That is how
    // `window.gearClosetStore` and `window.gearNameKey` (the ONE owner of "do
    // I already own this gear name", PR-SEP-1) both silently stopped existing
    // in the served app while their source and their own tests stayed green.
    //
    // So the two shapes are handled apart:
    //   - a default-exported DECLARATION keeps its body, because the binding
    //     is real and a classic script can hold it (`export default function
    //     f() {}` → `function f() {}`);
    //   - a default-exported EXPRESSION is dropped, because there is nothing
    //     to keep: a default export names no local binding, so the classic
    //     script has no use for the value. `export default gearClosetStore;`
    //     must disappear, not become a bare `default` keyword.
    const defDecl = /^\s*export\s+default\s+(async\s+function|function|class)\b/;
    if (defDecl.test(line)) {
      out.push(line.replace(/^\s*export\s+default\s+/, ''));
      continue;
    }
    if (/^\s*export\s+default\b/.test(line)) {
      continue;
    }
    // A named-export list is dropped for the same reason, and more sharply: it
    // creates no local binding either, so keeping it leaves a bare `{ a, b };`
    // — a BLOCK whose body is the comma expression `a, b`, which is valid
    // syntax but evaluates those names at that point in the script. Nothing in
    // the tree uses this form in a classic include today, so it is latent
    // rather than live; dropping it costs one line and removes the trap.
    if (/^\s*export\s*\{/.test(line)) {
      continue;
    }
    // Strip the `export ` prefix, keeping the declaration
    if (/^\s*export\s+(const\s+|var\s+|let\s+|function\s+|class\s+|async\s+|\{)/.test(line)) {
      out.push(line.replace(/^\s*export\s+/, ''));
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}
