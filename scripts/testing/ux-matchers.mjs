// scripts/testing/ux-matchers.mjs
// ---------------------------------------------------------------------------
// Phase 113 PR-N: Shared AGENTS.md §1-6 UI/UX compliance matchers.
//
// Used by:
//   - src/views/Landing.ux.tests.js
//   - src/auth/Login.ux.tests.js
//   - src/onboarding/Onboarding_Home.ux.tests.js (superseded — see DashboardView.tests.js)
//
// Design notes:
//   - Pure string/RegExp — no jsdom, no cheerio. The codebase has no DOM
//     parser dep and tests must run sub-500ms (file sizes up to 150KB).
//   - Each matcher returns either boolean (PASS/FAIL) or an array of
//     { reason, snippet } issues so multi-failure surfaces are easy to triage.
//   - Phase 113 PR-N is the LANDING of these matchers; if more pages need
//     UX tests later, add them here, not inline.
// ---------------------------------------------------------------------------

// Imports at the top of the module per Node.js convention (the previous
// 'bottom-of-file' placement was confusing to readers).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// ---------- HTML basics -----------------------------------------------------

/** Exactly one <h1>. Returns count of h1 tags. 0 = fail, 2+ = fail. */
export function countH1(html) {
  // Skip h1 inside <script>...</script> blocks (i18n dict has literal '<h1>' strings sometimes).
  const stripped = stripScriptAndStyle(html);
  // Capture all opening tags — handles <h1>, <h1 ...>, <h1 >, attributes, self-closing (rare but be safe)
  const re = /<h1\b[^>]*>/gi;
  return (stripped.match(re) || []).length;
}

/** <html lang="..."> — primary locale must be declared. */
export function getHtmlLang(html) {
  const m = html.match(/<html\b[^>]*\blang=("|')([^"']+)\1/i);
  return m ? m[2] : null;
}

/** <title>...</title> exists and length<N chars. Returns title or null. */
export function getTitle(html) {
  const m = html.match(/<title>([^<]*)<\/title>/i);
  return m ? m[1].trim() : null;
}

/** <meta name="description" content="..."> — returns content or null. */
export function getMetaDescription(html) {
  const m = html.match(/<meta\b[^>]*\bname=("|')description\1[^>]*\bcontent=("|')([^"']*)\2[^>]*>/i);
  if (!m) return null;
  return m[3];
}

/** <meta name="viewport" content="width=device-width, initial-scale=1.0"> exists. */
export function hasViewportMeta(html) {
  return /<meta\b[^>]*\bname=("|')viewport\1[^>]*\bcontent=("|')[^"']*\bwidth=device-width\b[^"']*\1/i.test(html)
    || /<meta\b[^>]*\bcontent=("|')[^"']*\bwidth=device-width\b[^"']*\1[^>]*\bname=("|')viewport\2/i.test(html);
}

/** Skip-link present and points to an in-page anchor (#main-content is the codebase convention). */
export function hasSkipLink(html) {
  // Match both `class="skip-link"` (canonical) and `class="skip-to-content"` (Landing also has one inline).
  return /<a\b[^>]*\bhref=("|')#main-content\1[^>]*\bclass=("|')[^"']*\bskip-(?:link|to-content)\b/i.test(html)
    // Older HTML may have class first:
    || /<a\b[^>]*\bclass=("|')[^"']*\bskip-(?:link|to-content)\b[^"']*\1[^>]*\bhref=("|')#main-content\2/i.test(html);
}

// ---------- a11y landmarks and structure -----------------------------------

/** Count of semantic landmark tags in the visible markup (after stripping scripts/styles). */
export function countLandmarks(html) {
  const s = stripScriptAndStyle(html);
  return {
    header: (s.match(/<header\b/gi) || []).length,
    nav:    (s.match(/<nav\b/gi) || []).length,
    main:   (s.match(/<main\b/gi) || []).length,
    section: (s.match(/<section\b/gi) || []).length,
    footer: (s.match(/<footer\b/gi) || []).length,
  };
}

/** <img> tags missing alt="..." or with empty alt on NON-decorative (no aria-hidden). Returns issue objects. */
export function findImagesWithoutAlt(html) {
  const issues = [];
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    // Skip when explicitly decorative (aria-hidden + no alt, OR alt="")
    // AGENTS.md §3 row 4: decorative images use empty alt="" — that's PASS, not FAIL.
    if (/\balt=("")/i.test(tag)) continue;
    if (/\balt=("|')([^"']+)\1/i.test(tag)) continue; // has meaningful alt
    if (/\baria-hidden=("|')true\1/i.test(tag) && !/\balt=("|')[^"']+\1/i.test(tag)) {
      // decorative-with-aria-hidden (no alt) — should still have alt="" per WCAG, but aria-hidden forgives.
      // Flag as a soft warning so the contributor understands the WCAG recommendation.
      issues.push({ reason: 'decorative img with aria-hidden but no alt="" (WCAG prefers alt="" too)', snippet: tag.slice(0, 140) });
      continue;
    }
    issues.push({ reason: '<img> missing alt attribute', snippet: tag.slice(0, 140) });
  }
  return issues;
}

// ---------- AGENTS.md §5: fonts -------------------------------------------

/** <link rel="preload" as="font" type="font/woff2" crossorigin>. Returns list of preload link matches. */
export function getFontPreloadLinks(html) {
  // Match any <link> with rel containing "preload" + as="font" + type="font/woff2" or "font/ttf" (crossorigin either order).
  // Variable fonts may be delivered as TTF (truetype-variations) or WOFF2 (woff2-variations).
  const links = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    if (!/\brel=("|')preload\1/i.test(tag)) continue;
    if (!/\bas=("|')font\1/i.test(tag)) continue;
    if (!/\btype=("|')font\/(woff2|ttf)\1/i.test(tag)) continue;
    if (!/\bcrossorigin\b/i.test(tag)) continue;
    links.push(tag);
  }
  return links;
}

// ---------- AGENTS.md §6: interactive UX -----------------------------------

/** :focus-visible ring defined (AGENTS.md §6 row 1). Returns boolean. */
export function hasFocusVisibleRing(html) {
  return /:focus-visible\b[^{]*\{[^}]*outline\s*:/i.test(html);
}

/** @media (prefers-reduced-motion: reduce) media query (AGENTS.md §6 row 7). Returns boolean. */
export function hasReducedMotionQuery(html) {
  return /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i.test(html);
}

/** Find <button>/<a role=button>/<input type=submit> lackin an accessible name. */
export function findInteractiveWithoutAccessibleName(html) {
  const issues = [];
  const re = /<(?:button|a|input)\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const isButton = /^<button\b/i.test(tag);
    const isAnchor = /^<a\b/i.test(tag);
    const isInput = /^<input\b/i.test(tag);

    // Skip: type="hidden", inputs without role=button (text/email/password don't need an extra aria-label),
    // links whose visible text is non-empty.
    if (isInput) {
      // Hidden inputs + inputs WITHOUT role=button are exempt — the associated <label> handles their name.
      if (/\btype=("|')hidden\1/i.test(tag)) continue;
      if (!/\brole=("|')button\1/i.test(tag)) continue;
    }

    // Pass if any of these is true:
    //   - aria-label="..." or aria-labelledby="..."
    //   - aria-hidden (decorative)
    //   - For <a>: has visible text content (checked separately by caller)
    //   - For <button>: explicitly empty <button></button> with aria-label already passed above
    //   - type="submit" / type="button" with a <form> association handled by surrounding context
    const hasAriaLabel = /\baria-label=("|')[^"']+\1/i.test(tag);
    const hasAriaLabelledby = /\baria-labelledby=("|')[^"']+\1/i.test(tag);
    const isAriaHidden = /\baria-hidden=("|')true\1/i.test(tag);
    if (hasAriaLabel || hasAriaLabelledby || isAriaHidden) continue;

    if (isAnchor) {
      // Anchors get checked separately for visible text — we don't track textContent here, so
      // only flag anchors that have neither aria-label nor aria-labelledby AND appear empty.
      // Conservative: leave anchor-check to caller's textContent-aware test.
      continue;
    }

    if (isButton) {
      issues.push({ reason: '<button> without aria-label / aria-labelledby / inner text', snippet: tag.slice(0, 140) });
      continue;
    }

    if (isInput && /\brole=("|')button\1/i.test(tag)) {
      issues.push({ reason: '<input role="button"> without aria-label', snippet: tag.slice(0, 140) });
    }
  }
  return issues;
}

/** Subset: anchors with aria-hidden relative to skip-link should NOT be flagged (they're the decorative icon span). */
export function findAnchorsLikelyEmpty(html) {
  // Crude check: <a ...></a> with no whitespace between > < / no children. We look for
  //   <a ... attr="..."> [whitespace only] </a>
  // and exclude ones that have aria-label.
  const issues = [];
  const re = /<a\b[^>]*>\s*<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    if (/\baria-label=("|')[^"']+\1/i.test(tag)) continue;
    if (/\baria-hidden=("|')true\1/i.test(tag)) continue;
    issues.push({ reason: 'empty <a></a> without aria-label or aria-hidden', snippet: tag.slice(0, 140) });
  }
  return issues;
}

// ---------- WCAG 2.5.5 target sizing (best-effort string check) -----------

/** Find CSS rules for interactive selectors whose width/height/min-WH is BELOW 44px. Heuristic only. */
export function findSmallInteractiveSelectors(html) {
  // Look for lines like:
  //   .selector { width: NNpx; height: NNpx; ... }
  // where NN < 44. We only flag interactive selectors that we know are buttons/anchors.
  const interactiveSelectors = /\.(?:btn|button|tab|chip|pill|home-?indicator|status-badge|nav-lang|auth-pill|tier-badge|cta|mockup-dot)\b/gi;
  const issues = [];
  // Naively split on '}' to get rules.
  const rules = html.split(/}/);
  for (const rule of rules) {
    if (!interactiveSelectors.test(rule)) continue;
    // Reset lastIndex because we use /g with test.
    interactiveSelectors.lastIndex = 0;
    const widthMatch = rule.match(/\bwidth\s*:\s*(\d+)\s*px/i);
    const heightMatch = rule.match(/\bheight\s*:\s*(\d+)\s*px/i);
    const minWidthMatch = rule.match(/\bmin-width\s*:\s*(\d+)\s*px/i);
    const minHeightMatch = rule.match(/\bmin-height\s*:\s*(\d+)\s*px/i);
    const paddingMatch = rule.match(/\bpadding\s*:\s*(\d+)\s*px/i);
    const fontMatch = rule.match(/\bfont-size\s*:\s*(\d+)\s*px/i);

    // Effective tap area = max(width + 2*paddingX, min-width).
    // Padding can be '10px 14px' shorthand — split to handle horizontal/vertical.
    // For simplicity, parse first number as vertical padding fallback.
    const width = widthMatch ? parseInt(widthMatch[1], 10) : null;
    const height = heightMatch ? parseInt(heightMatch[1], 10) : null;
    const minWidth = minWidthMatch ? parseInt(minWidthMatch[1], 10) : null;
    const minHeight = minHeightMatch ? parseInt(minHeightMatch[1], 10) : null;

    const effectiveW = minWidth || width || 0;
    const effectiveH = minHeight || height || 0;

    // Skip rules that explicitly tap-target via ::after/::before hit-area expander (a known pattern in this codebase).
    // We can't perfectly match from string alone, but we can detect by looking for adjacent `::before` or `::after`
    // content rules with negative offsets. That's covered by the dedicated hit-area audit (audit-dashboard-ux.mjs).
    // Here we just emit a *warning*, not a hard fail, for small interactive chrome.

    if (effectiveW > 0 && effectiveW < 44 && effectiveH > 0 && effectiveH < 44) {
      // Skip known hit-area-expander selectors — exact match against the canonical list.
      // status-badge has a ::before -8px inset that adds 16px (visible+exp = 44px+ on a 28px badge).
      // db-user-pill has a ::after -3px offset (44px+).
      const selectorMatch = rule.match(/\.([a-z0-9-]+)/i);
      const selectorName = selectorMatch ? selectorMatch[1] : '';
      const knownExpandedSelectors = new Set([
        'status-badge', 'db-user-pill', 'bmc-corner-btn', 'tab-btn',
        'auth-pill', 'fake-tab'
      ]);
      if (knownExpandedSelectors.has(selectorName)) continue;

      issues.push({
        reason: `selector .${selectorName}: ${effectiveW}x${effectiveH}px is below WCAG 2.5.5 44×44px (no hit-area expander found)`,
        snippet: rule.slice(0, 180)
      });
    }
  }
  return issues;
}

// ---------- i18n contract (this codebase's inline pattern) -----------------

/** Per AGENTS.md §1 inline-i18n: `const i18nDict = { en: {...}, es: {...} }` literal vs an externalized async fetch. */
export function hasInlineI18nDict(html) {
  return /const\s+i18nDict\s*=\s*\{/i.test(html);
}

/** All custom-tooltip divs have `data-i18n="..."` attribute (the i18n walker contract). */
export function findOrphanTooltips(html) {
  const issues = [];
  // Strings first — the codebase uses <div class="custom-tooltip">.
  // Walk each opening tag; flag if `class="custom-tooltip"` present WITHOUT `data-i18n="..."`.
  // We tolerate attribute order variations via explicit per-attr regexes.
  const re = /<div\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    if (!/\bclass=("|')[^"']*\bcustom-tooltip\b/i.test(tag)) continue;
    const hasI18n = /\bdata-i18n=("|')[^"']+\1/i.test(tag);
    if (!hasI18n) {
      issues.push({ reason: '<div class="custom-tooltip"> without data-i18n', snippet: tag.slice(0, 180) });
    }
  }
  return issues;
}

/** Any element with role="status" or role="alert" should have aria-live (polite or assertive). */
export function findAriaLiveViolations(html) {
  const issues = [];
  const re = /<(?:div|span|p|section)\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const hasStatus = /\brole=("|')status\1/i.test(tag);
    const hasAlert = /\brole=("|')alert\1/i.test(tag);
    if (!hasStatus && !hasAlert) continue;
    const hasAriaLive = /\baria-live=("|')(?:polite|assertive)\1/i.test(tag);
    if (!hasAriaLive) {
      issues.push({
        reason: `element with role="${hasStatus ? 'status' : 'alert'}" missing aria-live`,
        snippet: tag.slice(0, 180)
      });
    }
  }
  return issues;
}

// ---------- Form a11y (Login.html-specific) --------------------------------

/** Find <input> tags missing an associated <label for="..."> within the same document. */
export function findInputsWithoutLabel(html) {
  const issues = [];
  // 1. Extract every input ID from the markup.
  const inputs = [];
  const inputRe = /<input\b[^>]*\bid=("|')([^"']+)\1[^>]*>/gi;
  let m;
  while ((m = inputRe.exec(html)) !== null) {
    const tag = m[0];
    const id = m[2];
    // Skip hidden inputs (don't need labels).
    if (/\btype=("|')hidden\1/i.test(tag)) continue;
    inputs.push({ id, tag });
  }
  // 2. Extract every label[for="..."].
  const labelRe = /<label\b[^>]*\bfor=("|')([^"']+)\1[^>]*>/gi;
  const labelledIds = new Set();
  while ((m = labelRe.exec(html)) !== null) {
    labelledIds.add(m[2]);
  }
  // 3. Inputs without an associated label, and lacking aria-label/aria-labelledby, are flagged.
  for (const { id, tag } of inputs) {
    if (labelledIds.has(id)) continue;
    if (/\baria-label=("|')[^"']+\1/i.test(tag)) continue;
    if (/\baria-labelledby=("|')[^"']+\1/i.test(tag)) continue;
    issues.push({ reason: `<input id="${id}"> missing <label for="${id}"> and missing aria-label`, snippet: tag.slice(0, 140) });
  }
  return issues;
}

// ---------- Helpers --------------------------------------------------------

/** Strip <script>...</script> + <style>...</style> + <!-- comments --> so regex matches don't trip on literals. */
export function stripScriptAndStyle(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

/** Count occurrences of an opening tag with optional attributes. */
export function countTag(html, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  return (html.match(re) || []).length;
}

// ---------- Raw-string io helpers (used by *.ux.tests.js per-page suites) ----
//
// These are minimal-thickness helpers so each *.ux.tests.js file can stay
// focused on test assertion logic. The heavyweight extractor helpers above
// are for reuse across the 3 pages; these are read-as-string + escape + run.

// Reads UTF-8 source synchronously. Wraps fs.readFileSync so the tests can
// stay one-line "import + grab" instead of repeating the import dance.
export function readSource(filePath) {
  return readFileSync(filePath, 'utf8');
}

// Escapes a string for safe injection into a RegExp constructor in the tests.
// Tests sometimes need dynamic regexes (e.g. for an id matched from a
// skip-link href), so we expose this instead of leaving callers to
// hand-roll escape logic.
export function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Asserts that `source` matches `pattern`. Throws an `AssertionError`
// (not a generic `Error`) so Node's test runner formats the failure cleanly
// with its stack-trace prefix + ✘ symbol. Pattern may be either a RegExp
// (preferred for complexity) or a string (treated as a REGEX SOURCE —
// the way callers intuitively want; node's RegExp constructor parses
// \s, \d, [^]+, etc. naturally). NOTE: we dropped the prior
// escapeRegex()-pass step because it double-escaped backslashes (e.g.
// `\s` from a JS string literal became literal `\`+`s` after one round of
// escapeRegex, then broken regex semantics).
export function ensureMatches(source, pattern, why = 'expected pattern missing') {
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  if (!re.test(source)) {
    const snippet = source.slice(0, 120).replace(/\s+/g, ' ');
    assert.fail(
      `[ux-matchers.ensureMatches] ${why}\n  pattern: ${re}\n  source[0..120]: ${snippet}`,
    );
  }
}

// Asserts that `source` does NOT match `pattern`. The inverse of
// ensureMatches — used for "this codebase does NOT do X" assertions.
export function ensureAbsent(source, pattern, why = 'unexpected pattern present') {
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  if (re.test(source)) {
    const m = source.match(re);
    const snippet = m ? m[0].slice(0, 120) : source.slice(0, 120);
    assert.fail(
      `[ux-matchers.ensureAbsent] ${why}\n  pattern: ${re}\n  matched: ${snippet}`,
    );
  }
}
