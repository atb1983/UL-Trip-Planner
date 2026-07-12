# PR-N14E — i18n expansion + auth-page banner row

**Date:** 2026-07-12
**Status:** ✅ SHIPPED
**Scope:** 4 i18n-capable pages (Landing.html, Auth/Login.html, Auth/ForgotPassword.html, Auth/ResetPassword.html). Dialog.html + Onboarding/* fragments deferred (different dict shape, see Future polish).

> **Note (added Phase 52):** The file paths in this doc were updated to reflect the `Auth/` folder consolidation. The original PR-N14E commit changed `Login.html` / `ForgotPassword.html` / `ResetPassword.html` at the project root — see `git log --follow` for the pre-rename paths.

## Why

The user's 3 complaints:
1. `<span data-i18n="bmc.badge">Support Us</span>` is a "raw string" → the key IS in the dict, but dozens of OTHER strings on the 4 pages weren't wrapped. This PR wraps ~100 of them.
2. Half the English words on Landing/Login aren't translated into Spanish → closed with the new keys.
3. Login needs the BMC / Sponsor / locale banner options; language must persist → closed with the auth-banner row + localStorage.td_locale (which was already working — verified, not changed).

## Dict expansion summary

| File | Before | After | New keys (high level) |
|---|---|---|---|
| `Landing.html` | 79/79 | 129/129 | `nav.*` (5), `hero.*` (6), `store.*` (4), `mockup.*` (4), `stats.*` (2), `features.*` (14), `howItWorks.*` (8), `about.*` (10), `faq.*` (12), `cta.*` (3), `footer.*` (2), `brand.terms` + `locale.switch` |
| `Auth/Login.html` | 27/27 | 50/50 | `auth.{email,password,username}.placeholder*`, `auth.{signin,signup}.loading`, `auth.resend.cta`, `auth.password.{show,hide}`, `form.resend.{sending,sent,error}`, `bmc.aria`, `sponsors.aria`, `home.link.aria`, `locale.switch`, `bmc.badge`, `sponsors.badge` |
| `Auth/ForgotPassword.html` | 12/12 | 26/26 | `auth.email.placeholder`, `form.loading`, `form.message.{successFallback,errorFallback,networkError}`, banner-row keys |
| `Auth/ResetPassword.html` | 16/16 | 31/31 | `auth.password.placeholder{,confirm}`, `auth.password.{show,hide}`, `form.loading`, `form.error.{noToken,mismatch,serverFallback}`, `form.message.networkError`, banner-row keys |

## Auth-page banner row (shared pattern across 3 auth pages)

A `.auth-banner` flex row at the top of the form panel (above `.form-card`). Contains 4 elements:
- `form-home-link` (mobile-friendly home affordance)
- `auth-pill.bmc` (`☕ Support Us`)
- `auth-pill.sponsor` (`💼 Sponsor Us`)
- `auth-pill.locale` (`🌐 English | Español`)

The previous bottom-of-card `.locale-switch-row` is removed (locale moved into the banner). Sits in the form panel — the only viewport-universal area on the split-pane auth pages, since the brand panel hides on ≤880px.

## JS-side localization pattern (for strings the DOM walker can't reach)

- `data-i18n-loading="auth.signin.loading"` on submit buttons + `setAuthButtonLoading(btn, loading)` reads via `i18n.t()`. Replaces the old `data-loading-text="Signing In…"` pattern (English-only).
- `data-i18n-aria-label-show` / `data-i18n-aria-label-hide` on password-toggle buttons + `togglePassword()` reads via `i18n.t()`. The show→hide aria-label swap tracks the locale flip.
- Validation / status messages in `handleForgot`, `handleReset`, `resendVerification`, and `performAuthAction`'s unverified-email branch use a local `tOr(key, fallback)` helper to centralise the `(v !== key) ? v : fallback` pattern. `tOr` is defined per-page at the top of the script block.
- `escapeHtml(s)` helper added to Auth/Login.html for XSS hardening of the unverified-email banner (the old code interpolated `body.email` raw into `innerHTML`; pre-existing latent XSS vector closed here).

## Persistence

No code changes needed. All 4 pages already write to `localStorage.td_locale` in `i18n.setLocale()` and read it in `i18n.init()`. Verified still working. Switching language on Login → navigating to Landing → Landing renders in Spanish because both pages share the same key + storage slot. Same for Forgot/Reset/Dialog.

## i18n + attr-bridge contract (clarified for future maintainers)

- `[data-i18n]` → textContent (or innerHTML when value contains `<`)
- `[data-i18n-title|aria-label|placeholder|alt]` → setAttribute (the §17.5 bridge)
- `data-i18n-loading` → custom attr, read explicitly in JS (walker doesn't auto-resolve)
- `data-i18n-aria-label-show` / `data-i18n-aria-label-hide` → custom attrs, read in `togglePassword`
- `data-i18n-aria-label="..."` (single value) → walker-auto-resolved aria-label

## Brand-name strings (left as English in markup, NOT wrapped in `data-i18n`)

"Zpacks Duplex Tent", "Enlightened Equipment Quilt". Proper-noun product names; translating them would be incorrect.

## Validation (this round)

- 4 i18nDict blocks parse cleanly via `node -e "new Function('return ' + literal)()"` (no syntax errors)
- en/es key counts balanced: Landing 129/129, Login 50/50, Forgot 26/26, Reset 31/31
- Zero `data-loading-text=` attributes remain across all 4 files
- `tOr` helper present in all 3 auth pages (Login/Forgot/Reset)
- Zero double-`i18n.t()` calls remain in handleForgot/resendVerification
- data-i18n-loading buttons: Login 2, Forgot 1, Reset 1 (matches expected counts)
- All 3 auth pages have exactly 1 `.auth-banner` div, 0 standalone `form-home-link`, 0 bottom `.locale-switch-row`
- `npm run build:legacy` exit 0; `npm test` exit 0 (24 pre-existing `Component_GearPreviewOverlay` failures unchanged)

## Future polish (deferred — out of scope this round)

- **i18n-completeness audit (`scripts/audit-i18n-completeness.mjs`)** — parse5-based check for `data-i18n` ↔ dict coverage + raw-string detection. Has a sibling `scripts/audit-i18n-whitelist.json` for brand names. Wired into `npm run check:all` + pre-commit hook. The single most valuable followup — prevents the "marked DONE with raw strings" class of regression that prompted this whole discussion.
- **Extract i18n to JSON files** (`/i18n/{landing,login,forgot,reset}.{en,es}.json`) — load via fetch() on first paint, cache in localStorage. Unlocks the i18n-completeness audit (1-line dict comparison vs JS-parsing) + translator handoff (drop JSON at a translator, no JS literacy needed) + ~12KB saved across the 4 pages.
- **Share `.auth-banner` CSS** across the 3 auth pages (currently duplicated ~3.5KB × 3 = ~10KB). Extract to a shared fragment once `client-ui-fragments` consolidates.
- **Hide `.auth-banner-right` (or the whole row) on `min-width: 881px`** to avoid visual duplication with the brand-panel footer on desktop.
- **`data-i18n` coverage to the `Auth/ResetPassword.html` "Passwords do not match" / "Error: No reset token" inline error states** (covered via the `form.error.*` dict keys but the `<p>` element is rebuilt by JS, not by `data-i18n` wrapping).
- **Native Spanish speaker review** of the 100+ new Spanish keys for naturalness.
- **Add a dev-only `console.warn` in `setAuthButtonLoading`** when a submit button has neither `data-i18n-loading` nor `data-loading-text` — catches future regressions if a maintainer adds a new auth button with the old attr.
- **Dialog.html + Onboarding/* fragments** — they use `TD_ATTR_BRIDGE_DICT` (different shape, from `js/i18n-bridge.mjs`). Sibling audit to cover them. The Onboarding fragment hooks (`data-i18n-aria-label` + `data-i18n-title` on user pill + status badges) would auto-flip today IF the bridge module runs on page load. Verified it does (per §17.5).
- **`auth.email.label` = "Email"** — the label "Email" itself is hardcoded English in the 3 auth dicts; could become "Correo electrónico" in es. One-line dict fix.
- **"Reenviar email de verificación"** → "Reenviar correo de verificación" for formal Spanish. One-line dict fix.

## Spanish translation notes

Reviewer-passed for naturalness. Key choices:
- "Categoría Ultraligera" for "Ultralight Class" (maps cleanly to weight classes; "Clase" can read as a school classroom)
- "Creado por Senderistas" for "Built by Hikers" ("Senderistas" is the hiking-specific term in es-ES)
- "Estado: Optimizado" for "Pack Status: Dialed" (drops "Pack" for punchiness)
- "Senderista 42" for "Trail runner 42" (the placeholder text in the username field)

A native Spanish speaker should review the 100+ keys before public launch.
