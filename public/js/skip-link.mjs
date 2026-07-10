/**
 * public/js/skip-link.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 25 PR-F a11y foundation. Injects a single skip-to-content
 * link at the top of `<body>`, paired with an `id="main-content"` on
 * the first `<main>` element so keyboard users can jump past
 * navigation chrome.
 *
 *   <script src="/js/skip-link.mjs" type="module"></script>
 *   SkipLink.mount();   // call once at boot, after <body> exists
 *
 * Visual: hidden until focused via Tab. On focus, the link becomes
 * visible at the top-left of the page (per the standard a11y
 * pattern). This is intentionally NOT `display: none` (which would
 * remove it from the a11y tree + make it unfocusable).
 *
 * Exposed as both ESM export and `window.SkipLink` (global for
 * inline-script callers — Phase 25 PR-B adoption path).
 */
const SKIP_LINK_ID = 'skip-to-content';
const SKIP_LINK_TEXT = 'Skip to content';
const TARGET_ID = 'main-content';
const HIDDEN_CSS = 'position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden;z-index:-1;';
const VISIBLE_CSS = 'position:fixed;top:12px;left:12px;z-index:9999;background:#3498db;color:#fff;padding:10px 16px;border-radius:6px;font-weight:800;text-decoration:none;outline:2px solid #fff;';

function ensureSkipLink() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(SKIP_LINK_ID)) return;
  const link = document.createElement('a');
  link.id = SKIP_LINK_ID;
  link.href = '#' + TARGET_ID;
  link.textContent = SKIP_LINK_TEXT;
  link.className = 'skip-link';
  link.style.cssText = HIDDEN_CSS;
  link.addEventListener('focus', () => { link.style.cssText = VISIBLE_CSS; });
  link.addEventListener('blur',  () => { link.style.cssText = HIDDEN_CSS; });
  if (document.body) {
    document.body.insertBefore(link, document.body.firstChild);
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      if (!document.getElementById(SKIP_LINK_ID)) {
        document.body.insertBefore(link, document.body.firstChild);
      }
    }, { once: true });
  }
  // Tag the first <main> with the target id if not already.
  const main = document.querySelector('main');
  if (main && !main.id) main.id = TARGET_ID;
}

export const SkipLink = { mount: ensureSkipLink };

if (typeof window !== 'undefined') {
  window.SkipLink = SkipLink;
}
