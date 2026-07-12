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
 */
export function escapeIncludeDirectivesInComments(content) {
  let out = '';
  let i = 0;
  // mode ∈ { 'normal', 'html' (<!-- ... -->), 'jsBlock' (/* ... */),
  //          'jsLine' (// ... up to \n) }
  let mode = 'normal';
  const len = content.length;

  while (i < len) {
    if (mode === 'normal') {
      // Try comment openers in priority order. HTML opener checked first
      // (longer signature) so `<!--` doesn't accidentally trip over the
      // JS line opener `//` if some future template has `<!--` adjacent
      // to a `//`-prefixed JS block (none today).
      if (content.startsWith('<!--', i)) {
        mode = 'html';
        out += '<!--';
        i += 4;
        continue;
      }
      if (content.startsWith('/*', i)) {
        mode = 'jsBlock';
        out += '/*';
        i += 2;
        continue;
      }
      if (content.startsWith('//', i)) {
        mode = 'jsLine';
        out += '//';
        i += 2;
        continue;
      }
      out += content[i];
      i += 1;
      continue;
    }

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
