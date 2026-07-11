# Phase 51 — PR-N11: Legacy #webapp-modal-overlay → globalShowSharedModal

**Owner:** TBD
**Status:** Draft — scope locked, implementation deferred pending UX validation
**Parent:** `phase-51-pr-n10-stack-derived-z-index.md` (shipped, address UX_AUDIT P8)
**Related:** `phase-51-pr-n10-z-index-registry.md` (the `:root --z-*` registry this PR builds on)

> **Why this PR exists:** Phase 51 PR-N10 shipped the "where am I?" affordance (back button + "N / M" stack badge) for the 17+ modals built on the shared-modal system (`globalShowSharedModal`). But 20+ modals across 7 source files still use the LEGACY `#webapp-modal-overlay` system with dark gray chrome, z-index `10002`, no focus-trap, no ESC LIFO, and no stack indicator. This PR migrates them so the affordance reaches 100% of modals.

---

## 0. TL;DR

| Metric | Today | After PR-N11 | After PR-N12 (deferred) |
|---|---|---|---|
| Modals on `#webapp-modal-overlay` (legacy) | ~20 sites across 7 files | 0 (all migrated) | 0 |
| Modals on `globalShowSharedModal` (shared-modal system) | 17+ | 17+ | 17+ |
| Modals with "where am I?" affordance (back + stack badge) | 17+ | 17+ + 6 migrated in PR-N11 | 17+ + 6 + 1 cross-frame saved-location picker |
| Modals with focus-trap | 17+ | 17+ + 6 | 17+ + 7 |
| Modals with ESC LIFO + live-prune stack | 17+ | 17+ + 6 | 17+ + 7 |

PR-N11 (this PR) = 6 source files + CSS additions, ~30 minutes of manual editing.
PR-N12 (deferred) = `Dialog_SavedLocation.html` cross-frame case, separate PR because it requires browser smoke-testing through the iframe boundary.

---

## 1. Scope (PR-N11 v1)

### 1.1 Source files (6 total)

| File | Sites | Migration shape |
|---|---|---|
| `Client_QuickEditors.html` | 4 modal triggers (L9, L64, L95, L126) | Replace `globalShowWebAppModal(html, title, false)` → `globalShowSharedModal({id, icon, title, bodyHtml: html})` |
| `Component_StartDateSelection.html` | 1 modal trigger (L13) | Same shape. MISSION WINDOW CONFIGURATION |
| `Component_CrewQuickEditor.html` | 1 modal show + 1 reset (L37, L49, L777) | Replace direct-DOM show + max-width mutation + reset with `globalShowSharedModal({id, bodyHtml})` + CSS override |
| `Global_Animation_Effects.html` | 2 unhide sites (L25, L55) | Stub-only in PR-N11 (full migration deferred — see §5.1) |
| `Component_Preferences.html` | 3 lookups (L902, L922, L1053) | Repoint lookups (`#webapp-modal-overlay .modal-content` → `#smc-preferences .smc-body`, `#webapp-modal-overlay .modal-header` → `#smc-preferences .smc-header` — the Preferences modal is ALREADY a shared-modal, these lookups just target the wrong id) |
| `Global_UI_Renderers.html` | `globalCloseWebAppModal` definition | KEEP as backward-compat fallback that delegates to `globalCloseTopmostModal()` |
| `Styles.html` (+ `public/Styles.html`) | new CSS rules | Per-modal overrides (see §3) |

### 1.2 Deferred to PR-N12 (cross-frame "iframe dance")

| File | Sites | Why deferred |
|---|---|---|
| `Dialog_SavedLocation.html` | 5+ cross-frame sites (L3233, L3273, L3286, L3287, L3358) | These all use `window.parent.document.getElementById('webapp-modal-overlay')` to manage the PARENT's modal from within the iframe. The migration needs a stable id for the parent's shared-modal (`smc-saved-location-picker`) and the iframe code needs to be re-pointed from `'webapp-modal-overlay'` to `'smc-saved-location-picker'` AND from `.modal-header` / `.modal-content` to `.smc-header` / `.smc-body` (the new shared-modal class names). Browser smoke-testing required to confirm the cross-frame DOM access still works after the repointing. |

---

## 2. Stable id mapping (the canonical naming convention)

The codebase already uses `smc-{feature}` for shared-modal ids (e.g. `smc-user-profile`, `smc-packed-gear-overview`, `smc-preferences`). This PR follows the same convention:

| File | Line | Function | Stable id | Icon | Title |
|---|---|---|---|---|---|
| `Client_QuickEditors.html` | L9 | `globalOpenTitleEditor` | `smc-title-editor` | `📝` | EDIT MISSION TITLE |
| `Client_QuickEditors.html` | L64 | `globalOpenLocationQuickEditor` | `smc-location-quick-editor` | `📍` | EDIT LOCATION |
| `Client_QuickEditors.html` | L95 | `globalOpenWindowQuickEditor` | `smc-window-quick-editor` | `🪟` | MISSION WINDOW |
| `Client_QuickEditors.html` | L126 | `globalOpenSoloTeamQuickEditor` | `smc-solo-team-quick-editor` | `👥` | SOLO / TEAM |
| `Component_StartDateSelection.html` | L13 | `globalToggleCustomWindow` | `smc-mission-window-config` | `🛰️` | MISSION WINDOW CONFIGURATION |
| `Component_CrewQuickEditor.html` | L30-49 | `globalOpenCrewQuickEditor` | `smc-crew-quick-editor` | `👥` | ADVENTURE TEAM |
| `Global_Animation_Effects.html` | L25 | `globalGoToGearMessage` | `smc-gear-loadout` | `🛠️` | GEAR LOADOUT (PR-N11 = stub, full in PR-N13) |
| `Global_Animation_Effects.html` | L55 | `globalFireMissionCommitSequence` | `smc-mission-deployed` | `🚀` | MISSION DEPLOYED (PR-N11 = stub, full in PR-N13) |
| `Dialog_SavedLocation.html` | (cross-frame) | (saved-location picker) | `smc-saved-location-picker` | `📍` | FAVOURITE LOCATIONS (PR-N12) |

Validation: each id is HTML5-safe (regex `/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/`), unique across the app, descriptive of the feature, kebab-case for readability.

---

## 3. CSS additions to `Styles.html` + `public/Styles.html`

Two new per-modal overrides, inserted AFTER the Phase 51 PR-N7 (premium blueish chrome) block:

```css
/* Phase 51 PR-N11: per-modal CSS overrides for the migrated legacy modals.
   Each rule is scoped to the shared-modal overlay's unique id so the
   default 760px max-width + 20px body padding can be tuned per-modal
   without bleeding into other shared-modals. */
.shared-modal-overlay#smc-crew-quick-editor .shared-modal-card {
  max-width: 800px; /* Override the default 760px so the crew editor can fit the full team table */
}
.shared-modal-overlay#smc-saved-location-picker .smc-body {
  padding: 0; /* Zero-out the body padding so the iframe picker fills the card edge-to-edge (PR-N12) */
}
```

---

## 4. Backward-compatibility strategy

| Element | Decision | Rationale |
|---|---|---|
| `globalCloseWebAppModal` in `Global_UI_Renderers.html` | KEEP as-is, but body changed to delegate to `globalCloseTopmostModal()` | The function is still called by `globalCloseTopmostModal` (shared-modal core) as the fallback when the stack is empty. Repointing it to topmost would create infinite recursion (topmost → webapp-modal → topmost). The new body: `if (window.__sharedModalStack && window.__sharedModalStack.length) globalCloseTopmostModal(); else document.getElementById('webapp-modal-overlay').classList.add('hidden');` |
| `globalShowWebAppModal` in `Client_Modals.html` (if it still exists) | KEEP as-is, but docstring updated to point to `globalShowSharedModal` for new code | Same rationale — backward-compat for any unmigrated callers |

---

## 5. Stub-only migrations (defer the full migration but mark with JSDoc)

### 5.1 `Global_Animation_Effects.html` L25/L55

Both functions set `#modal-title` + `#modal-body` inline THEN unhide the overlay. The full migration requires capturing the body HTML as a string and passing it to `globalShowSharedModal` — which means refactoring each function's body. For PR-N11, just replace the unhide line with a JSDoc comment + leave the legacy unhide. PR-N13 (deferred) captures the bodyHTML.

```js
// Phase 51 PR-N11: this still uses the legacy #webapp-modal-overlay
// because the animation runs synchronously after #modal-title + #modal-body are
// set inline. A full migration to globalShowSharedModal would need to refactor
// the function to construct the bodyHtml as a string and pass it to the shared-modal.
// Deferred to PR-N13 alongside the Dialog_SavedLocation cross-frame migration.
const overlay = document.getElementById('webapp-modal-overlay');
if (overlay) overlay.classList.remove('hidden');
```

### 5.2 `Component_CrewQuickEditor.html` L37 + L49

Same pattern as 5.1: the function sets `.modal-content` max-width inline, then sets `#modal-title` + `#modal-body`, then unhides. The max-width mutation is replaced with a CSS comment (the CSS rule in §3 handles it). The L49 unhide gets a JSDoc comment + the call to `globalCloseWebAppModal()` is replaced with `globalCloseTopmostModal()`.

---

## 6. Step-by-step migration recipe

For each of the 6 source files:

1. **Read the exact line content** of the `globalShowWebAppModal` call (paste from editor if the line spans 200-500+ characters)
2. **Construct the stable id** from §2 (or look up the function context)
3. **Replace** `globalShowWebAppModal(\`<div style="padding: 20px;">${VAR}</div>\`, "TITLE", false);` with `globalShowSharedModal({ id: "smc-{feature}", icon: "EMOJI", title: "TITLE", bodyHtml: VAR });`
4. **Remove the `<div style="padding: 20px;">` wrapper** (the shared-modal adds 20px body padding via `.smc-body`; leaving the wrapper gives 40px)
5. **Replace close calls** — every `globalCloseWebAppModal();` in this file becomes `globalCloseTopmostModal();` so closing goes through the shared-modal stack path
6. **Mirror the edit** to `public/index.html` (Dialog.html include path via `npm run build`) AND the /public/ mirror if applicable

For `Component_Preferences.html`:

1. **Find the 3 lookups** using `#webapp-modal-overlay .modal-content` and `#webapp-modal-overlay .modal-header`
2. **Repoint** to `#smc-preferences .smc-body` and `#smc-preferences .smc-header` (the Preferences modal is ALREADY a shared-modal with id `smc-preferences`; these are just lookups target the wrong element)

For `Styles.html`:

1. **Find the Phase 51 PR-N7 block** (the premium blueish chrome comment marker)
2. **Insert the PR-N11 CSS additions** AFTER its closing `*/`
3. **Mirror** to `public/Styles.html`

For `Global_UI_Renderers.html`:

1. **Read the `globalCloseWebAppModal` definition** (currently 7 lines, sets `#webapp-modal-overlay.hidden = true`)
2. **Replace the body** with the delegate-to-topmost pattern (4. above)

---

## 7. Verification commands (run in parallel after all edits)

```bash
# Build pipeline (propagates Dialog.html includes → public/index.html)
npm run build

# Lint the edited source files
node scripts/audit-html-orphans.mjs Client_QuickEditors.html
node scripts/audit-html-orphans.mjs Component_StartDateSelection.html
node scripts/audit-html-orphans.mjs Component_CrewQuickEditor.html
node scripts/audit-html-orphans.mjs Component_Preferences.html
node scripts/audit-html-orphans.mjs Styles.html
node scripts/audit-html-orphans.mjs public/Styles.html

# Test suite (should be 0 new failures; the pre-existing 19 in Component_GearPreviewOverlay are unrelated)
npm test 2>&1 | tail -20

# vm.Script parse all inline blocks in the edited files
node --input-type=module -e "...check script..."

# Project audit
node scripts/audit-god-files.mjs 2>&1 | tail -5

# Sanity checks
echo "0 globalShowWebAppModal in migrated files: $(grep -c 'globalShowWebAppModal' Client_QuickEditors.html)"
echo "4 globalShowSharedModal in Client_QuickEditors: $(grep -c 'globalShowSharedModal' Client_QuickEditors.html)"
echo "0 #webapp-modal-overlay in Component_Preferences: $(grep -c 'webapp-modal-overlay' Component_Preferences.html)"
echo "3 #smc-preferences in Component_Preferences: $(grep -c '#smc-preferences' Component_Preferences.html)"
```

---

## 8. Acceptance criteria

- `grep -c 'globalShowWebAppModal'` returns 0 in `Client_QuickEditors.html` and `Component_StartDateSelection.html`
- `grep -c 'globalCloseWebAppModal'` returns 0 in all 6 source files (replaced with `globalCloseTopmostModal`)
- `grep -c '#webapp-modal-overlay'` returns 0 in `Component_Preferences.html`
- `grep -c '#smc-preferences'` returns 3 in `Component_Preferences.html`
- The new CSS rules are present in both `Styles.html` and `public/Styles.html`
- All 4 quick editor modals open correctly when clicking their respective buttons
- The MISSION WINDOW CONFIGURATION modal opens correctly
- The CREW QUICK EDITOR modal opens with 800px max-width (verifies the CSS override)
- The Preferences modal's fullscreen toggle still works (verifies the L902/L922/L1053 lookups are correctly repointed)
- npm test exit 0 (no new failures; same 19 pre-existing in `Component_GearPreviewOverlay` are unrelated)
- npm run build exit 0 (Dialog.html includes + new CSS propagate to public/index.html)

---

## 9. PR-N12 (deferred) — the iframe dance

| Concern | Detail |
|---|---|
| File | `Dialog_SavedLocation.html` |
| Sites | L3233, L3273, L3286, L3287, L3358 |
| Shape | Cross-frame (`window.parent.document.getElementById('webapp-modal-overlay')` → `window.parent.document.getElementById('smc-saved-location-picker')`) |
| Class renames | `.modal-content` → `.smc-body`, `.modal-header` → `.smc-header`, `.modal-close` → `.smc-btn-close` |
| CSS | Already added in PR-N11 `.smc-body { padding: 0 }` for `smc-saved-location-picker` (the iframe picker fills the card edge-to-edge) |
| Risks | Cross-frame DOM access can fail silently (TypeError if the parent's document is inaccessible); requires browser smoke-test to confirm fullscreen toggle + close buttons work |
| Estimated scope | ~50 lines across the iframe-triggered functions (the full-screen buttons + the injected save button + the pagehide cleanup) |

---

## 10. Open questions

1. **Should `globalShowWebAppModal` be kept as a backward-compat shim?** The function still exists in `Client_Modals.html` (if not already removed in PR-N4). If kept, docstring updated to point at `globalShowSharedModal`. If removed, any unmigrated caller fails. Recommend KEEP with docstring update.
2. **Should `globalCloseWebAppModal` log a deprecation warning when called?** Could be: `console.warn('[modal] globalCloseWebAppModal is deprecated, use globalCloseTopmostModal');`. Helps catch unmigrated callers. Recommend YES for dev mode (skip in prod via `if (window.__DEV__)`).
3. **Should the 4 PR-N11 quick editor modals share a common wrapper class (e.g. `.smc-quick-editor-body`) for shared CSS?** E.g. if they all need the same `.smc-body` padding override. Decide per-modal: 3 of them are simple forms (no special styling), 1 (location editor) might need full-width input. Recommend NO common class — each is small enough to not need it.
4. **PR-N13 timing:** The 2 deferred `Global_Animation_Effects.html` migrations (GEAR LOADOUT + MISSION DEPLOYED) — when? Suggest: bundle with PR-N14 (a dedicated "animation cleanup" PR that also pulls all the inline animations to CSS keyframes).

---

## 11. References

- `phase-51-pr-n10-stack-derived-z-index.md` (PR-N10 — shipped, the foundation this PR builds on)
- `phase-51-pr-n10-z-index-registry.md` (PR-N10 — the `:root --z-*` registry)
- `UX_AUDIT.md` §3 P8 ("17+ modals with no central 'where am I?' indicator") — the audit finding this PR addresses for the legacy modals
- `js/shared-modal/core.mjs` — the canonical shared-modal API (5 public functions: `globalRenderSharedModal`, `globalShowSharedModal`, `globalCloseSharedModal`, `globalCloseTopmostModal`, `globalSetModalSaveState`)
- `Styles.html` — the styling conventions for shared-modal chrome (`.smc-header`, `.smc-body`, `.smc-title`, `.smc-icon`, `.smc-btn`, etc.)
- `Client_Modals.html` — the inline fallback for shared-modal core (Phase 51 PR-N1 safety net)
