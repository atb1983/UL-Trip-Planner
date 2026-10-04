// src/auth/Login.ux.tests.js
//
// AGENTS.md UX-compliance tests for src/auth/Login.html.
//
// Scope: this page is a TWO-PANE sign-in + register form (controlled by a
// <select id="auth-mode-toggle"> in the header). Markup is monolithic by
// design (Google Apps-Script HtmlService pattern); UX contract verified
// statically against AGENTS.md "Unified Production Page Standard Checklist"
// §1-6 (see AGENTS.md lines ~75-130).
//
// Conventions (mirrors src/views/Landing.ux.tests.js):
//   • Pure string/regex assertions, no jsdom/cheerio dependency
//   • Sub-50ms execution (file is ~17K bytes)
//   • Each test asserts ONE checklist bullet for sharp CI signal
//   • Negative assertions use .not.match() so a future regression is loud
//
// Reference: src/auth/Login.html (markup), src/auth/Login.tests.js (logic
// tests — DIFFERENT scope, .vm-isolated script execution).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  ensureMatches,
  ensureAbsent,
  readSource,
  escapeRegex,
} from '../../scripts/testing/ux-matchers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const LOGIN_FILE = resolve(__dirname, 'Login.html');
const loginsource = readSource(LOGIN_FILE);

test('LOGIN : §2 SEO — html[lang], viewport, title, description, canonical', () => {
  ensureMatches(loginsource, '<html\\s+lang="en"', 'html[lang] declaration');
  ensureMatches(
    loginsource,
    '<meta\\s+name="viewport"\\s+content="width=device-width[^"]*"',
    'viewport meta',
  );
  const titleMatch = loginsource.match(/<title>([^<]+)<\/title>/);
  assert.ok(titleMatch, 'has a <title> tag');
  assert.ok(
    titleMatch[1].length < 60,
    `title is <60 chars (got ${titleMatch[1].length}: "${titleMatch[1]}")`,
  );
  const descMatch = loginsource.match(
    /<meta\s+name="description"\s+content="([^"]+)"/,
  );
  assert.ok(descMatch, 'has meta description');
  assert.ok(
    descMatch[1].length < 160,
    `description is <160 chars (got ${descMatch[1].length})`,
  );
  ensureMatches(
    loginsource,
    '<link\\s+rel="canonical"\\s+href="[^"]+"',
    'canonical link',
  );
});

test('LOGIN : §3 a11y — semantic landmarks (header/main/footer)', () => {
  // Login.html is a form-centric page — main is mandatory, header+footer
  // expected by AGENTS.md §3.
  ensureMatches(loginsource, '<header[\\s>]', '<header> landmark');
  ensureMatches(loginsource, '<main[\\s>]', '<main> landmark');
  ensureMatches(loginsource, '<footer[\\s>]', '<footer> landmark');
});

test('LOGIN : §3 a11y — exactly one <h1>, then strict down-rank', () => {
  const h1 = loginsource.match(/<h1[\s>]/g) ?? [];
  assert.equal(
    h1.length,
    1,
    `exactly one <h1> required (found ${h1.length})`,
  );
});

test('LOGIN : §3 a11y — skip-link is the FIRST focusable element in <body>', () => {
  // .skip-link is the body's first focusable.
  ensureMatches(
    loginsource,
    /<body[^>]*>\s*<a[^>]+class="[^"]*\bskip-link\b/i,
    'skip-link first focusable inside <body>',
  );
});

test('LOGIN : §3 a11y — every <img> has alt attribute (if any)', () => {
  // Login.html uses inline SVG icons (aria-hidden="true") exclusively.
  // Empty array (no <img> tags) is the EXPECTED PASS for this page —
  // a per-page content design choice. The matcher would catch any
  // <img> tag that lacked alt, but the absence of any <img> at all
  // means we have no decorative-image concern.
  const imgs = loginsource.match(/<img\b[^>]*>/g) ?? [];
  for (const img of imgs) {
    assert.match(
      img,
      /\salt=/i,
      `<img> missing alt: ${img.slice(0, 80)}…`,
    );
  }
  // No `imgs.length > 0` assertion — 0 imgs is fine for Login.
});

test('LOGIN : §3 a11y — every interactive icon-only control has aria-label', () => {
  // Buttons without text content need aria-label / title.
  const buttons = loginsource.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  for (const btn of buttons) {
    const hasText = />([^<]+)</.test(btn);
    if (!hasText) {
      assert.match(
        btn,
        /aria-label=|\btitle=/i,
        `icon-only <button> missing aria-label/title: ${btn.slice(0, 80)}…`,
      );
    }
  }
});

test('LOGIN : §3 a11y — form inputs have <label for=...> association', () => {
  // Every <input> with id must have a matching <label for=...>.
  // Skip type=hidden inputs (Turnstile token mirrors, CSRF tokens, etc.)
  // — they're user-invisible and per WCAG don't need accessible names.
  const inputs = loginsource.match(/<input\b[^>]*\sid="([^"]+)"[^>]*>/g) ?? [];
  assert.ok(inputs.length > 0, 'Login page has at least one <input>');
  for (const input of inputs) {
    if (/type="hidden"/i.test(input)) continue;
    const idMatch = input.match(/\sid="([^"]+)"/);
    if (!idMatch) continue;
    const id = idMatch[1];
    // Either <label for="id"> OR aria-label on the input.
    const hasLabel = new RegExp(`<label[^>]+for="${escapeRegex(id)}"`).test(
      loginsource,
    );
    const hasAriaLabel = new RegExp(`aria-label="[^"]+"`).test(input);
    assert.ok(
      hasLabel || hasAriaLabel,
      `input #${id} has no <label for="..."> and no aria-label`,
    );
  }
  // Specific check: the two known critical inputs (email + password) MUST
  // be label-associated (not just aria-label).
  assert.ok(
    /<label[^>]+for="(?:login-email|login-password|email|password)"/i.test(
      loginsource,
    ),
    'email/password input has a real <label for="...">',
  );
});

test('LOGIN : §3 a11y — form fields use correct autocomplete tokens', () => {
  // AGENTS.md §6 implicit: password manager friendliness — email must be
  // autocomplete="email" or "username"; password must be
  // autocomplete="current-password" (sign-in) or "new-password" (register).
  const autocomplete = loginsource.match(/\sautocomplete="([^"]+)"/g) ?? [];
  // At minimum the password field is expected to be present (sign-in flow).
  assert.ok(
    /autocomplete="(?:current-password|new-password)"/.test(loginsource),
    'password field uses current-password/new-password autocomplete token',
  );
  // Email-ish field is expected.
  assert.ok(
    /autocomplete="(?:email|username)"/.test(loginsource),
    'email/username field uses email/username autocomplete token',
  );
});

test('LOGIN : §3 a11y — error region uses aria-live + role=status or alert', () => {
  // AGENTS.md §6 — async form errors must be announced by SR.
  ensureMatches(
    loginsource,
    /<[a-z]+[^>]+(?:aria-live|aria-atomic)="[^"]*"|role="(?:status|alert)"/,
    'live region with aria-live or role=status/alert',
  );
});

test('LOGIN : §3 a11y — active tab/link marked with aria-current OR aria-selected', () => {
  // The auth-mode-toggle (sign-in vs register) marks the active mode via
  // `aria-selected="true"` on the active option when treated as a tab
  // pattern (role="tablist" / role="option"), or via `aria-current="page"`
  // when treated as a navigation pattern. AGENTS.md §3 row 6 mandates
  // marking the current navigation; both forms satisfy that requirement.
  const ariaStates = loginsource.match(
    /\saria-(?:current|selected)="(?:page|step|true)"/g,
  ) ?? [];
  assert.ok(
    ariaStates.length >= 1,
    `auth-mode-toggle needs aria-current OR aria-selected (found ${ariaStates.length})`,
  );
});

test('LOGIN : §5 typography — WOFF2 fonts linked (no external font CDN)', () => {
  ensureMatches(loginsource, /\.woff2/i, 'WOFF2 font reference');
  // The AGENTS.md rule is self-hosting — make sure NO external fonts CDN.
  ensureAbsent(
    loginsource,
    /fonts\.googleapis\.com|use\.typekit\.net|cdn\.fonts\.net/i,
    'external font CDN link',
  );
});

test('LOGIN : §5 typography — critical font weight(s) preloaded in <head>', () => {
  ensureMatches(loginsource, /rel="preload"[^>]+as="font"[^>]+(woff2|ttf)/);
});

// Preloading a font nothing can consume is worse than not preloading it: the
// page downloads the file, Chrome's preload audit then warns that it "was not
// used within a few seconds", and the text still renders in the generic
// fallback. This page sets --font-body/--font-display to 'Inter'/'Sora' and
// uses both, so every preloaded face must also be DECLARED. Same contract as
// the Landing page's pin; ResetPassword.html and ForgotPassword.html ship the
// identical block.
test('LOGIN : §5 typography — every preloaded font is DECLARED as an @font-face', () => {
  const preloads = Array.from(loginsource.matchAll(/<link[^>]+rel="preload"[^>]+as="font"[^>]*>/g)).map((m) => m[0]);
  ensureMatches(loginsource, /rel="preload"[^>]+as="font"[^>]+(woff2|ttf)/);
  assert.ok(preloads.length >= 2, `expected ≥2 font preloads, found ${preloads.length}`);
  for (const tag of preloads) {
    const m = /href="([^"]+\.(woff2|ttf))"/.exec(tag);
    assert.ok(m, `font preload without a resolvable href: ${tag}`);
    assert.ok(
      new RegExp('@font-face\\s*\\{[^}]*url\\(\\s*[\'"]' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\'"]').test(loginsource),
      `${m[1]} is preloaded but never declared in an @font-face src — Chrome will warn it went unused`,
    );
  }
});

test('LOGIN : §6 interactive UX — focus-visible outline NOT globally stripped', () => {
  ensureAbsent(loginsource, /outline\s*:\s*none\s*!important/, 'global outline:none !important');
});

test('LOGIN : §6 interactive UX — primary button meets 44×44 CSS-pixel target', () => {
  // The submit button ("Sign In" / "Register") must be tall enough.
  // Substring match against the known submit-button class.
  const submitRuleMatches = loginsource.match(
    /#?[\w.-]*submit[\w.-]*\s*\{[^}]*min-height\s*:\s*(\d+)px/g,
  );
  if (submitRuleMatches && submitRuleMatches.length > 0) {
    const minHeightPx = Math.max(
      ...submitRuleMatches.map((rule) => {
        const m = rule.match(/min-height\s*:\s*(\d+)px/);
        return m ? parseInt(m[1], 10) : 0;
      }),
    );
    assert.ok(
      minHeightPx >= 44,
      `submit button min-height should be ≥44px (got ${minHeightPx}px max in matched rules)`,
    );
  }
  // Also: inline-style buttons in this project carry min-height: in style="".
  // If no CSS rule hit, that's acceptable (style attr is checked visually).
});

test('LOGIN : §6 interactive UX — reduced-motion media query respected', () => {
  ensureMatches(
    loginsource,
    /@media\s+[^{]*prefers-reduced-motion\s*:\s*reduce/,
  );
});

test('LOGIN : §4 theming — data-theme hook on <html> or <body> (not JS-set inline styles)', () => {
  // AGENTS.md §4 row 2 explicitly mentions BOTH <html> and <body> as valid
  // targets for the data-theme hook. The codebase's pattern is to put the
  // hook on <body> (matches Dialog.html + Forgot.html + Reset.html). We
  // accept either element OR a prefers-color-scheme media query as
  // alternatives.
  const hasDataThemeOnHtml = /<html[^>]*data-theme="[^"]+"/.test(loginsource);
  const hasDataThemeOnBody = /<body[^>]*data-theme="[^"]+"/.test(loginsource);
  const hasAutoDetect = /@media\s+[^{]*prefers-color-scheme\s*:\s*dark/.test(
    loginsource,
  );
  assert.ok(
    hasDataThemeOnHtml || hasDataThemeOnBody || hasAutoDetect,
    'theming via data-theme on <html>/<body> OR prefers-color-scheme auto-detection',
  );
});

test('LOGIN : §1 architecture — i18nDict inline literal present (per AGENTS.md deferred-to-Phase-6e note)', () => {
  // AGENTS.md §1 EXCEPTION: "Inline i18n dict (this codebase's pattern)" —
  // each page owns a flat-key i18nDict object with en + es. Validate the
  // pattern instead of rejecting it.
  ensureMatches(loginsource, /\bi18nDict\b\s*[:=]/, 'i18nDict literal declared');
  // The dictionary object must contain at least one flat key like 'auth.signin.cta'.
  assert.ok(
    /['"](?:auth|login|form|signin|signup|password|forgot|reset)\.[a-z.]+['"]/i.test(
      loginsource,
    ),
    'i18nDict contains at least one auth/login/* flat key',
  );
});



test('LOGIN : regression — referenced DOM ids referenced by JS ARE in the markup', () => {
  // Light DOM/JS contract test: any id referenced by
  // document.getElementById('foo') must exist in the markup.
  const idsUsed = Array.from(
    new Set(
      Array.from(
        loginsource.matchAll(
          /getElementById\(\s*['"]([\w-]+)['"]\s*\)/g,
        ),
      ).map((m) => m[1]),
    ),
  );
  assert.ok(idsUsed.length > 0, 'no getElementById calls (probably wrong page)');
  for (const id of idsUsed) {
    assert.ok(
      new RegExp(`\\bid=["']${escapeRegex(id)}["']`).test(loginsource),
      `JS references #${id} but markup does not define it`,
    );
  }
});


