# Nonce CSP migration — plan

**Status:** proposed. **Scope owner:** F-8 in
[`security-performance-audit-2026-11-13.md`](./security-performance-audit-2026-11-13.md).
**Measured:** 2026-11-13 against a built `public/`.

This is a plan, not an implementation. It exists because this migration has
already failed once in this repository, and the shape of that failure is
documented in `server/security-baseline.js`: a nonce was generated and published
in `script-src`, **zero** inline blocks carried it, and the browser refused every
one of the app's inline scripts. The lesson is not "nonces are hard" — it is that
the policy change and the stamping must be one atomic step, and that the browser,
not the header, decides whether it worked.

---

## 0. Goal, non-goals, and what "done" means

**Goal.** Remove `'unsafe-inline'` from `script-src` and `style-src`, replacing it
with a per-response nonce that every inline block carries — including the blocks
that only exist after a fragment loader creates them at runtime.

**Non-goals (each is its own decision, not a prerequisite):**

- `script-src-attr` / `style-src-attr` `'unsafe-inline'`. Event-handler and
  style **attributes** cannot carry a nonce; the CSP spec has no mechanism for
  it. They must stay `'unsafe-inline'` unless the ~224 handler attributes are
  refactored into listeners. This plan keeps them and says so out loud.
- Removing `'unsafe-eval'` from development. It is already absent in production.
- Reviewing or self-hosting the third-party script hosts (`SCRIPT_HOSTS`).

**Done means:** a production-mode browser run of every entry point and every
fragment loader records **zero** `securitypolicyviolation` events, every inline
`<script>`/`<style>` in the served HTML carries a nonce, and a blocking gate
fails when a new unstamped block appears.

---

## 1. Starting point (measured, not estimated)

| Surface | Count | Where |
|---|---|---|
| `<script>` in `public/index.html` | **141** | 93 inline, 48 with `src`, 59 `type="module"` |
| `<style>` blocks in `public/index.html` | **109** | inlined by the include pipeline |
| `<script>` in `public/modals.html` / `landing.html` | 16 / 4 | separate documents, same policy |
| `nonce=` attributes in all of them | **0** | nothing is stamped today |
| Inline event-handler attributes | ~224 | 170 `onclick`, 17 `oninput`, 12 `onmouseover`, 12 `onmouseout`, 7 `onblur`, 6 `onfocus`, … |
| Runtime `<script>` creation | **6 sites** | see §3.4 |
| `srcdoc` producers (new documents) | **8 sites / 4 files** | see §3.5 |
| Fragment loaders | 5 entry points | `mount`, `remount`, `execScripts`, `preload`, `_injectHtmlWithScripts` |
| Fragments shipped | 1 (`map-view`) | `public/fragments/` |
| Browser tooling present | `playwright`, `@playwright/test` | already in `package.json` |

Two numbers deserve emphasis:

- **93 inline scripts + 109 inline styles in one document.** There is no
  "partial" here: the moment `script-src` contains a nonce, the browser ignores
  `'unsafe-inline'` for the whole directive. An unstamped block is not degraded,
  it is dead.
- **~224 handler attributes.** They are not covered by the nonce path at all.
  Today they work *because* `script-src` carries `'unsafe-inline'`. Phase 1 below
  exists solely so this risk is retired before the nonce risk starts.

---

## 2. The failure to design against

From `server/security-baseline.js` (verbatim intent, condensed):

1. A nonce was generated per response and put in `script-src`.
2. Per the CSP spec, a nonce in a source list makes the browser **ignore**
   `'unsafe-inline'` in that directive — including the "fall back" a reader
   assumes.
3. The document had zero `nonce` attributes. The browser blocked 93 inline
   scripts, and the app did not boot.

Design consequence, and the single most important property of this plan:

> **Stamping is inert.** A `nonce="…"` attribute on a block does nothing until
> the policy names a nonce. So we ship the stamping first, with the policy
> unchanged, and the migration's rollback is a one-line header change that does
> not touch a single HTML block.

---

## 3. The five surfaces that must carry the nonce

### 3.1 Static inline `<script>` (93 in the shell, 20 across modals/landing)

Emitted by the GAS-style include pipeline and Vite. They execute during parse, so
they cannot be stamped by JavaScript — the attribute has to be in the bytes the
server sends.

### 3.2 Inline `<style>` (109 in the shell)

`style-src` follows the same all-or-nothing rule. A nonce there disables
`'unsafe-inline'` for style *elements*; `style-src-attr 'unsafe-inline'` keeps
`style="…"` attributes working.

### 3.3 `type="module"` inline scripts (59)

Same attribute, same rule. Worth calling out because a module block that fails
silently breaks a feature without a console error in some browsers.

### 3.4 Scripts created at runtime (6 sites)

| Site | What it creates |
|---|---|
| `src/controllers/ModalsController.html:137` (`_runFragmentScript`) | inline body, appended to `<head>` — the runner every fragment script goes through |
| `src/controllers/ModalsController.html:2308` (`_execScriptsImpl`) | clone of an external `<script src>` from a fragment |
| `src/controllers/ModalsController.html:2384` (`_mountImpl`) | clone of fragment `<script>` nodes |
| `src/auth/Login.html:1679` | Turnstile `api.js` (external, allow-listed host) |
| `src/components/mapLeaflet.js:170` | Leaflet CDN script |
| `js/components/map-leaflet/overlays.mjs:54` | Leaflet CDN script |

The three external ones need no nonce (their origin is in `SCRIPT_HOSTS`), but
stamping them costs nothing and keeps one rule. The three inline ones are
**load-bearing**: `_runFragmentScript` is how Map View, All Gear Manager and the
lunar dialog execute their IIFE under the current policy.

### 3.5 `srcdoc` documents (8 sites / 4 files)

`js/shared-modal/utils.mjs:141`, `src/controllers/ModalsController.html:70`,
`src/views/JournalView.html:550`, `src/views/ActiveTripView.mjs:8522`.

A `srcdoc` iframe is a **new document**. It inherits the parent's CSP, including
the nonce source list — but inheritance of the *list* does not put the nonce
*value* on the child's script tags. Each producer must write the current nonce
into the markup it builds, which means the nonce has to be readable from
JavaScript at that moment (`window.__cspNonce`, §4.3).

---

## 4. Design

### 4.1 Issuing the nonce

`applyCspHeaders(res, env)` already runs per response, so issuance is local to it:
`crypto.randomBytes(16).toString('base64')`. Store it on `res.locals` (and on the
request for logging correlation, never for output). One nonce per document.

### 4.2 Threading it into the HTML

`public/` is gitignored build output and the shell is served with
`res.sendFile(...)`, so the nonce cannot be baked at build time. Options:

| Option | Verdict |
|---|---|
| (a) Per-request `String.replaceAll` on a ~12.4 MB document | Works, but re-scans and re-copies the whole shell per request. Measure before adopting. |
| (b) Stamp from JavaScript at boot | **Impossible** — inline scripts execute during parse, before any boot code runs. |
| (c) Build emits a placeholder; server splits the cached buffer on it and joins with the nonce | **Recommended.** One `split` per request over a cached `Buffer`, N+1 chunks, no re-scan, and it keeps `public/` a pure build artifact. |

The build (Vite plugin, next to the existing include resolution) emits
`nonce="__CSP_NONCE__"` on every inline `<script>` and `<style>`. A serve-time
middleware replaces the token. Until Phase 3, the policy does not mention a
nonce, so the attribute is inert — this is what makes the change safe to land.

**Cache correctness:** a nonce must never be reused across responses, so any HTML
response carrying one must be `Cache-Control: no-store` (or the nonce must be
outside the cached bytes). The current HTML responses are already private; this
must be asserted, not assumed.

### 4.3 Runtime helper (one, not six)

Publish the nonce once, then stamp through one function:

```js
window.__cspNonce = document.currentScript?.nonce || '';
window.__tdStampNonce = function (el) {
  if (el && window.__cspNonce && !el.getAttribute('nonce')) {
    el.setAttribute('nonce', window.__cspNonce);
  }
  return el;
};
```

Every site in §3.4 calls it before insertion; every producer in §3.5 interpolates
`window.__cspNonce` into the child markup it builds. Six ad-hoc copies is how the
one site nobody remembered becomes the outage.

### 4.4 Policy shape after the migration

```
script-src 'self' 'nonce-<per-response>' <SCRIPT_HOSTS>
script-src-attr 'unsafe-inline'                    ← handlers cannot be nonced
style-src  'self' 'nonce-<per-response>' <STYLE_HOSTS>
style-src-attr 'unsafe-inline'                     ← existing, unchanged
```

`script-src-attr` is **new** today: inline handlers currently ride on
`script-src`'s `'unsafe-inline'`. Adding a nonce without adding it in the same
change breaks all ~224 handlers.

---

## 5. Phases

Each phase ships on its own and has its own exit gate. Nothing here is
all-or-nothing except Phases 3–4.

| Phase | Change | Policy effect | Exit gate |
|---|---|---|---|
| **0. Instrument** | `securitypolicyviolation` reporting via the existing logging seam; `scripts/audit-inline-blocks.mjs`; Playwright harness (§6) | none | Census matches the built pages; harness green against today's policy |
| **1. Isolate attributes** | Add `script-src-attr 'unsafe-inline'` | none (adds a directive that restates current behaviour) | No handler-driven UI breaks; `security-baseline` tests updated |
| **2. Stamp everything** | Build emits `nonce="__CSP_NONCE__"`; server substitutes; runtime helper; 6 dynamic sites + 8 srcdoc producers | **none** — attribute is inert | Every inline block in the response carries a per-request value; zero behaviour change; audit gate passes |
| **3. Enforce on `landing.html`** | Nonce in `script-src` **for that document only**, behind `CSP_NONCE_ENFORCED` | landing only | Zero violations on landing; shell untouched |
| **4. Enforce the shell** | Nonce in `script-src` for `index.html`, `modals.html`, fragments | script axis clean | Zero violations across the §6 matrix, production build |
| **5. Style axis + cleanup** | Nonce in `style-src`; remove `'unsafe-inline'` from both element directives | both axes clean | §6 matrix green; audit gate blocks regressions |

Notes:

- Landing first because it is the cheapest document: 4 scripts, no fragments, no
  `srcdoc`.
- The style axis is deliberately last and separate: 109 blocks, no dynamic
  equivalents, so it carries none of the loader risk.
- Phase 2 is the long one. It is also the only phase that cannot break
  production, which is why it goes first.

---

## 6. Browser check — one assertion per fragment loader

Tooling is already present (`@playwright/test`). The harness runs against a
**production-mode** build, because the dev CSP adds `'unsafe-eval'` and localhost
origins and would hide exactly the failures we care about.

### 6.1 The two listeners, on every page

```js
const violations = [];
page.on('console', (m) => {
  if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
});
await page.addInitScript(() => {
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    window.__cspViolations.push({
      directive: e.effectiveDirective,
      blocked: e.blockedURI,
      sample: e.sample,
    });
  });
});
```

Fail on **any** violation whose `effectiveDirective` is `script-src-elem`,
`script-src-attr`, `style-src-elem`, or `style-src-attr`. A migration that merely
moves the failures elsewhere is not done.

### 6.2 Stamping assertion (per document)

```js
const stamped = await page.evaluate(() => {
  const inline = [...document.querySelectorAll('script:not([src])')];
  const styles = [...document.querySelectorAll('style')];
  return {
    scripts: inline.length,
    scriptsStamped: inline.filter((s) => s.nonce).length,
    styles: styles.length,
    stylesStamped: styles.filter((s) => s.nonce).length,
  };
});
```

`scripts === scriptsStamped` and `styles === stylesStamped` — the counts are the
census from §1, so a silent drop is visible as a number, not a vibe.

### 6.3 The loader matrix

| # | Loader / entry point | Drive it by | Must also assert |
|---|---|---|---|
| 1 | Shell boot | authenticated `GET /` | `window.__userIdentity` populated; 141/93/109 counts stamped |
| 2 | `FragmentLoader.preload('map-view')` (idle pre-warm) | wait 6 s after boot | zero violations from the pre-warm itself |
| 3 | `FragmentLoader.mount('map-view', …)` | open the map surface | map container non-empty; 0 violations |
| 4 | `FragmentLoader.remount(...)` | force the self-heal path | modal rebuilt, IIFE ran once |
| 5 | `FragmentLoader.execScripts(...)` | open All Gear Manager | panel renders rows |
| 6 | `_injectHtmlWithScripts` | open the lunar dialog | dialog opens; `window.onload` handler ran |
| 7 | Leaflet CDN inject (`mapLeaflet.js`, `overlays.mjs`) | same as #3 | tiles request issued (allow-listed host) |
| 8 | Turnstile inject (`Login.html:1679`) | load `/login.html` signed out | challenge iframe present |
| 9 | `srcdoc` modal (`shared-modal`) | open a server-rendered dialog | an in-dialog button works (child script ran) |
| 10 | Print/journal `srcdoc` (`JournalView`, `ActiveTripView`) | open the export preview | body content present, not empty |

Row 9 is the one most likely to fail: the child document needs its own stamped
blocks, and inheritance alone will not supply the value.

### 6.4 Where this runs

Local: `npx playwright install chromium` (one-time) then the harness. CI: the
same command; the browsers are not vendored. If the harness cannot run in an
environment, that is a **blocker for Phases 3–4**, not a reason to ship them
unverified — the previous outage is the proof.

---

## 7. Tests and gates that must change with the policy

- `server/security-baseline.tests.js:147-151` and
  `security-baseline.integration.tests.js:102-106` currently **assert**
  `'unsafe-inline'` in `script-src`/`style-src`. They must flip to asserting the
  nonce plus both `*-attr` directives in the same commit as the policy change.
  They should fail loudly before that commit — that is the point of having them.
- New `scripts/audit-inline-blocks.mjs`, wired into `check:gates`: every inline
  `<script>`/`<style>` in `public/*.html` and `public/fragments/*` must carry the
  placeholder. Fails on a new unstamped block, so "stamp everything" stays true
  as the codebase grows.
- New `server/csp-nonce.tests.js`: the nonce is per-response, unpredictable,
  base64-safe, identical in the header and every block, and absent from logs.

---

## 8. Risks

| Risk | Why it bites | Mitigation |
|---|---|---|
| Inline handlers (~224) | Nonces cannot apply to attributes; they break the moment `script-src` gains a nonce | Phase 1 adds `script-src-attr 'unsafe-inline'` first |
| `srcdoc` documents | Inherited policy, not inherited attribute | §3.5 threads `window.__cspNonce` into each producer |
| 12.4 MB shell per request | Per-request substitution cost | Chunked join on a cached buffer; measure p50/p95 before Phase 4 |
| Cached HTML | A reused nonce is a reused nonce | `no-store` on nonce-bearing HTML, asserted by test |
| Service worker (`public/sw.js`) | `worker-src`/`script-src` govern it, not the document nonce | Out of scope; verify it still registers in Phase 4 |
| Print/export views | Third `srcdoc` producer, easy to forget | §6.3 row 10 |
| Dev vs prod drift | Dev adds `'unsafe-eval'` | Harness runs prod build only; a second dev-mode smoke run checks nothing else regressed |

---

## 9. Rollback

Because stamping is inert, rollback is a header change and nothing else:

1. Remove the nonce from `script-src` / `style-src` → `'unsafe-inline'` applies
   again immediately; every stamped block keeps working (unused attribute).
2. The `CSP_NONCE_ENFORCED` flag (§5) makes that a config change, not a deploy.
3. The stamping, the audit gate and the harness all stay in place — they are
   what make the next attempt cheap.

No phase requires touching `public/` by hand, and no phase changes a build
artifact's meaning.

---

## 10. Open questions for whoever implements

1. Does the per-request substitution cost clear the budget on the 12.4 MB shell,
   or does the shell need splitting per route first?
2. Do any of the 93 inline blocks build their content from user data (they would
   need the existing escaping review before being trusted to run under a stricter
   policy)?
3. Is `worker-src` currently implicit from `default-src 'self'` — and does
   `sw.js` register cleanly once `script-src` is unbundled from `'unsafe-inline'`?
