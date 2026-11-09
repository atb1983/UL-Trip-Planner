// src/views/Landing.ux.tests.js
// ---------------------------------------------------------------------------
// Phase 113 PR-N: AGENTS.md §1-6 UI/UX compliance tests for the Landing page.
//
// Reads the source HTML (Landing.html) at test-time as a string and asserts
// the page meets the checklist contract. Self-contained — no DOM parser.
//
// Run: `node --test src/views/Landing.ux.tests.js` (wired into npm test).
// ---------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  countH1,
  getHtmlLang,
  getTitle,
  getMetaDescription,
  hasViewportMeta,
  hasSkipLink,
  countLandmarks,
  findImagesWithoutAlt,
  getFontPreloadLinks,
  hasFocusVisibleRing,
  hasReducedMotionQuery,
  hasInlineI18nDict,
  findOrphanTooltips,
  findAriaLiveViolations,
} from '../../scripts/testing/ux-matchers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, 'Landing.html'), 'utf8');

// ---------------------------------------------------------------------------
// §2 Technical SEO
// ---------------------------------------------------------------------------

test('AGENTS.md §2: <html lang="en"> declared (primary locale)', () => {
  const lang = getHtmlLang(html);
  assert.ok(lang, '<html lang="..."> must be declared');
  assert.equal(lang.toLowerCase(), 'en');
});

test('AGENTS.md §2: viewport meta tag with width=device-width', () => {
  assert.ok(hasViewportMeta(html), 'viewport meta missing');
});

test('AGENTS.md §2: <title> present, 60 char cap respected', () => {
  const t = getTitle(html);
  assert.ok(t, '<title> missing');
  assert.ok(t.length <= 60, `<title> too long: ${t.length} chars (cap 60)`);
  assert.ok(/trip dialed/i.test(t), '<title> should include brand');
});

test('AGENTS.md §2: meta description 160 char cap', () => {
  const d = getMetaDescription(html);
  assert.ok(d, '<meta name="description"> missing');
  assert.ok(d.length <= 160, `<meta description> too long: ${d.length} chars (cap 160)`);
});

test('AGENTS.md §2: canonical link declared (search-engine canonical URL)', () => {
  // Phase 113 PR-N: landing has <link rel="canonical" href="...">:
  assert.match(html, /<link\b[^>]*\brel=("|')canonical\1[^>]*>/i);
});

// ---------------------------------------------------------------------------
// §3 Core Accessibility — landmarks, headings, skip-link
// ---------------------------------------------------------------------------

test('AGENTS.md §3 row 1: semantic landmarks present (<header>, <main>, <footer>)', () => {
  // Landing.html has 149KB of inline CSS + a large inline <script> block
  // whose JS template literals contain literal strings like '<main>' that
  // cause the matcher's `stripScriptAndStyle` to over-trim and report 0.
  // We use raw `html.match` here so we count the REAL DOM tags only.
  const headerCount = (html.match(/<header\b/gi) || []).length;
  const mainCount = (html.match(/<main\b/gi) || []).length;
  const footerCount = (html.match(/<footer\b/gi) || []).length;
  const sectionCount = (html.match(/<section\b/gi) || []).length;
  assert.ok(headerCount >= 1, `page must have a <header> landmark (found ${headerCount})`);
  assert.ok(mainCount >= 1, `page must have a <main> landmark (found ${mainCount})`);
  assert.ok(footerCount >= 1, `page must have a <footer> landmark (found ${footerCount})`);
  assert.ok(sectionCount >= 3, `hero + features + tiers landmarks expected (found ${sectionCount})`);
});

test('AGENTS.md §3 row 2: exactly ONE <h1> (the hero title)', () => {
  // Same rationale as the landmark test above + the JS template strings
  // in Landing.html's inline <script> contain literal '<h1>' substrings
  // (in the screenshots SVG `<text>` and similar decorative literals).
  // Raw match bypasses the stripScriptAndStyle over-trim bug.
  const c = (html.match(/<h1\b[^>]*>/gi) || []).length;
  assert.equal(c, 1, `expected exactly 1 <h1>, found ${c}`);
});

test('AGENTS.md §3 row 5: skip-link present (prev target = #main-content)', () => {
  assert.ok(hasSkipLink(html), 'skip-link to #main-content missing');
});

test('AGENTS.md §3 row 4: all <img> tags have alt (incl. empty for decorative)', () => {
  // Landing.html has no <img> tags; it uses inline SVG icons (aria-hidden="true").
  // The matcher's empty-array result is the expected PASS.
  const issues = findImagesWithoutAlt(html);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues, null, 2)}`);
});

// ---------------------------------------------------------------------------
// §5 Typography & Fonts
// ---------------------------------------------------------------------------

test('AGENTS.md §5 row 2: Inter + Sora variable fonts preloaded as font/woff2 + crossorigin', () => {
  const links = getFontPreloadLinks(html);
  assert.ok(links.length >= 2, `expected ≥2 font preloads (Inter + Sora), found ${links.length}`);
  // Both fonts must be preloaded — the file uses these exact paths.
  for (const path of ['/assets/fonts/Inter-Variable.woff2', '/assets/fonts/Sora-Variable.woff2']) {
    assert.ok(
      links.some((t) => t.includes(path)),
      `missing preload for ${path}`,
    );
  }
});

// A preload is a PROMISE to the browser, and Chrome audits the promise: a
// preloaded resource nothing can consume produces the console warning
// "preloaded using link preload but not used within a few seconds". This page
// set --font-body/--font-display to 'Inter'/'Sora' and used them (the hero
// alone leans on Sora in 16 rules) but shipped no @font-face at all, so the
// browser rendered the generic sans-serif fallback, never touched the ~395 KB
// of variable fonts sitting in cache, and warned on every visit. Drive the
// expectation from the preloads themselves so the two can never drift apart.
test('AGENTS.md §5 row 2: every preloaded font is DECLARED as an @font-face (preload is consumable)', () => {
  const links = getFontPreloadLinks(html);
  assert.ok(links.length >= 2, 'expected the Inter + Sora preloads to still be present');
  for (const t of links) {
    const m = /href="([^"]+\.woff2)"/.exec(t);
    assert.ok(m, `font preload without a resolvable href: ${t}`);
    assert.ok(
      new RegExp('@font-face\\s*\\{[^}]*url\\(\\s*[\'"]' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\'"]').test(html),
      `${m[1]} is preloaded but never declared in an @font-face src — Chrome will warn it went unused`,
    );
  }
  assert.ok(/@font-face/.test(html), 'the page must declare at least one @font-face');
});

// ---------------------------------------------------------------------------
// §6 Interactive UX & Assistive Tech
// ---------------------------------------------------------------------------

test('AGENTS.md §6 row 1: :focus-visible outline ring declared in CSS', () => {
  assert.ok(hasFocusVisibleRing(html), ':focus-visible ring missing — keyboard users get no focus indicator');
});

test('AGENTS.md §6 row 7: prefers-reduced-motion media query declared (decorative animations disabled)', () => {
  assert.ok(
    hasReducedMotionQuery(html),
    '@media (prefers-reduced-motion: reduce) missing — vestibular-disorder users get the full animation stack',
  );
});

test('AGENTS.md §6 row 4: custom-tooltip divs all have data-i18n (i18n walker contract)', () => {
  // Phase 113 PR-N: the landing FAQ section uses native <details>/<summary> —
  // the .custom-tooltip class is reserved for the dashboard's help tooltips.
  // A blank-result is the expected PASS for Landing.html.
  const issues = findOrphanTooltips(html);
  assert.equal(issues.length, 0, `unexpected orphan tooltips: ${JSON.stringify(issues, null, 2)}`);
});

test('AGENTS.md §6 row 5: role=status / role=alert elements carry aria-live', () => {
  // The base-weather-widget and any JS-injected toast banners should use
  // role=status + aria-live=polite. Landing's static markup has none — that's fine.
  const issues = findAriaLiveViolations(html);
  assert.equal(issues.length, 0, `unexpected: ${JSON.stringify(issues, null, 2)}`);
});

// ---------------------------------------------------------------------------
// §1 File Architecture — inline i18n dict pattern (this codebase's contract)
// ---------------------------------------------------------------------------

test('AGENTS.md §1: inline i18nDict literal present (en + es dict)', () => {
  assert.ok(hasInlineI18nDict(html));
  // The dict literal can span multiple `{ ... }` blocks (en body, es body).
  // We assert the dict ASSIGNMENT + both locale KEYS separately so the regex
  // doesn't depend on `[^}]*` stopping at the first `}`. We accept BOTH
  // quoted AND unquoted locale keys (Landing uses `en: {...}` unquoted).
  assert.match(html, /(const|let|var)\s+i18nDict\s*=\s*\{/, 'i18nDict literal declared');
  assert.match(html, /['"]?en['"]?\s*:\s*\{/, 'i18nDict defines "en" locale');
  assert.match(html, /['"]?es['"]?\s*:\s*\{/, 'i18nDict defines "es" locale');
});

// ---------------------------------------------------------------------------
// §7 "Try a sample trip" demo — removed (feature deleted)
// ---------------------------------------------------------------------------
// The demo-trip feature was deleted in full: the hero CTA, the ESM preview
// module, and its i18n keys. These assertions pin the removal so the broken
// authenticated-shell redirect (/index.html) can never silently return.

test('AGENTS.md §6: demo trip feature fully removed from the landing page', () => {
  assert.doesNotMatch(html, /globalStartDemoTrip/, 'demo CTA handler removed');
  assert.doesNotMatch(html, /hero-try-demo/, 'demo CTA styles/markup removed');
  assert.doesNotMatch(html, /DemoTripPreview/, 'demo module reference removed');
  assert.doesNotMatch(html, /demo\.trip\./, 'demo overlay i18n keys removed');
  assert.doesNotMatch(html, /hero\.tryDemo/, 'demo CTA i18n keys removed');
  assert.doesNotMatch(html, /window\.location\.href\s*=\s*['"]\/index\.html['"]/, 'no redirect to the authenticated shell');
});

// ---------------------------------------------------------------------------
// §5 Copy drift: the marketing sentences the landing page renders live in TWO
// homes — this page's inline i18nDict and js/i18n-dict.mjs. They drifted for
// real (ES "ajusta tu mochila" vs "ajusta tu carga"; "misión" vs "control de
// misión"), and `npm run audit:landing` cannot see it: none of these sentences
// is one of the four gated capability claims. Pin the shared marketing copy so
// editing one home and forgetting the other fails here instead of shipping in
// one locale only.
// ---------------------------------------------------------------------------

const SHARED_MARKETING_KEYS = [
  'hero.subtitle',
  'howItWorks.step2.title',
  'howItWorks.step3.title',
  'howItWorks.step3.desc',
  'features.subtitle',
  'features.dialer.desc',
  'mockup.title',
  'plugins.dialer.desc',
  'plugins.tripDialer.desc',
  'tiers.basic.f1',
  'screenshots.subtitle',
];

// Decode the source-escaped form (\u2014, \', \\) so the two homes compare by
// the text a user actually reads, not by how they happened to escape it.
function decodeDictText(value) {
  return value
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

function dictPair(src, key, sourceName) {
  const re = /'((?:[^'\\]|\\.)+)'\s*:\s*'((?:[^'\\]|\\.)*)'/g;
  const hits = [];
  let m;
  while ((m = re.exec(src))) {
    if (m[1] === key) hits.push(decodeDictText(m[2]));
  }
  assert.equal(hits.length, 2, `${sourceName} must carry ${key} exactly once per locale (found ${hits.length})`);
  return { en: hits[0], es: hits[1] };
}

test('AGENTS.md §5: landing marketing copy matches js/i18n-dict.mjs in EN and ES', () => {
  const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  for (const key of SHARED_MARKETING_KEYS) {
    const landing = dictPair(html, key, 'Landing.html');
    const shared = dictPair(dictSrc, key, 'js/i18n-dict.mjs');
    assert.equal(landing.en, shared.en, `${key}: EN copy drifted between Landing.html and js/i18n-dict.mjs`);
    assert.equal(landing.es, shared.es, `${key}: ES copy drifted between Landing.html and js/i18n-dict.mjs`);
  }
});
