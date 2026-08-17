# Gear Selection Surfaces — Swap Drawer, Logic Tuner, Quick-Add Search — Audit & Recommendation

**Date:** 2026-08-13
**Update (2026-08-17):** the Logic Tuner modal is **retired** — `src/components/logicTuner/logicTunerModal.html` was deleted (legacy "Tune Gear Suggestion"; user decision). Swap flows now use **one shared drawer**: `src/components/GearSwapDialog.mjs` (window bridge `GearSwapDialog`) holds the Gear Picker markup + CSS, and BOTH the Gear Pack's row-swap drawer and the Gear Optimizer's Swap action (which renders it always-modal as `gp-swap-overlay gp-swap-overlay--modal`) consume it — the same dialog on every surface. The Gear Logic Manager (`logicTuner.html`) keeps its rule table but its cells are display-only (no tuner-modal swap/add actions), and the gear-preview overlay's editable hotspots open its inline closet picker instead. References below to the tuner modal are historical.

**Audited code (at time of writing):**
- `src/views/widgets/GearPackWidget.mjs` — Swap Item Alternative drawer + quick-add search
- `src/components/logicTuner/logicTunerModal.html` — Logic Tuner modal (1,498 lines; **deleted 2026-08-17**)
- `src/components/logicTuner/logicTuner.html` — Gear Logic Manager (formerly opened the tuner)
- `src/panels/GearClosetPanel.mjs` — canonical closet search (haystack reference)

**Scope:** three surfaces that all answer the same question — *"pick a gear item from my closet/library"* — with three different implementations. This document audits each, then recommends how (and whether) to unify them.

---

## 0. Executive summary

All three surfaces are functionally sound and individually useful, but they are **three separate implementations of the same primitive** (closet-item picker) that have drifted apart in matching, presentation, and safety:

| | Swap drawer | Logic tuner | Quick-add |
|---|---|---|---|
| Surface | card overlay | shared modal | inline dropdown |
| Source | `_getAllClosetItems()` (localStorage) | `getGearLibraryFull` RPC + cache | `_getAllClosetItems()` |
| Search haystack | none (5 auto-candidates) | name/brand/category | name/category |
| XSS risk | low (escaped) | **high (inline handlers + innerHTML)** | low (escaped) |
| Demo-data notice | **missing** | n/a (RPC data) | **missing** |

**Recommendation (TL;DR):**
1. **P0 — fix the Logic Tuner XSS now** (two real vectors: attribute breakout in inline `onclick` + unescaped `innerHTML` with user-controlled gear names).
2. **P1 — fix the concrete bugs** (swap weight-delta is wrong for NOT-IN-CLOSET rows; quick-add shows a false "Added to Pack" toast for already-packed items; search haystack parity; demo notice on swap/quick-add when the closet is empty).
3. **P2 — yes, unify via the quick search**: extract one shared **closet-picker primitive** (matcher + candidate row) and give the **swap drawer a search input** that reuses it. The tuner converges on the same matcher but keeps its table/override semantics.
4. **Do NOT merge the tuner into the drawer** — rule-override selection and pack-swap have different semantics; share primitives, not surfaces.

---

## 1. Surface A — Swap Item Alternative (drawer)

### 1.1 How it works

- Entry: row 🔄 button (`data-gp-swap` on real rows, `data-gp-missing-swap` on recommendation rows) → `_openSwapDrawer(slotEl, item, filtered)`.
- The drawer is a **card-scoped absolute overlay** (`.gp-swap-overlay` inside the widget card, `role="dialog" aria-modal="true"`), NOT a shared modal — it lives inside the widget's own markup so it survives re-mounts trivially.
- Candidates: `_getSwapAlternatives(item, filtered)`:
  - Reads the whole closet via `_getAllClosetItems()` (owned localStorage closet, **or a hard-coded demo list when the closet is empty**).
  - Excludes the source item + everything already in the pack (`filtered`).
  - Buckets by **prefix category match** (handles `'Clothing'` vs `'Clothing 🧥'`), falls back to first-5-any-category. Cap 5.
  - Each option: icon, name, category, weight, weight **delta** vs the source (`+120g heavier` / `-45g saved`).
- Apply: `_applySwap` mutates `window.lastApiResult.totalList` (replacing the source in place, or pushing the replacement when the source was a missing recommendation), migrates `td_gear_checklist` (packed state), `td_gear_worn_state` (worn state), clears stale ghost entries, re-mounts, flashes the swapped row, and toasts.
- A11y: initial focus to the close button, Esc closes (card-level keydown), focus restored to the trigger on close.

### 1.2 Strengths

- Fast, contextual, zero navigation: candidates are pre-scoped to the source's category.
- Weight delta (`saved`/`heavier`) is exactly the information a packer needs.
- State migration on apply is careful and well-tested (packed/worn/ghost maps all handled; missing-slot swaps start packed with correct worn hint).
- Swap into a missing slot has a dedicated, correct path.
- Esc + focus restore already wired.

### 1.3 Issues (by severity)

| # | Severity | Issue | Location |
|---|---|---|---|
| A1 | **Med** | **Demo closet items appear as swap candidates when the closet is empty** — `_getAllClosetItems()` returns a hard-coded demo list, and the drawer has no demo notice. The user can swap into gear they don't own, with no indication. The widget already has a canonical demo-notice strategy (`.gp-wx-demo` for weather) — same pattern should cover closet-demo candidates. | `_getSwapAlternatives` → `_getAllClosetItems` |
| A2 | **Med** | **Weight delta is wrong for NOT-IN-CLOSET rows** — the row shows `~280 g typical` (`_typicalWeight`), but `_getSwapAlternatives` computes `delta = candidate.weight - Number(sourceItem.weight || 0)`; recommendation rows have **no `.weight` field** → delta = full candidate weight → every option renders `+Xg heavier`, none render `saved`. Should compare against the same `_typicalWeight` the row displays. | `_getSwapAlternatives` (delta line) |
| A3 | **Low-Med** | **No search inside the drawer** — max 5 candidates, first-match category prefix, no way to type/scan for a specific item. This is the gap the user's "quick search as swap candidates" idea targets (see §4). | `_openSwapDrawer` / `_renderSwapOptions` |
| A4 | **Low** | **No focus trap** — `role="dialog" aria-modal="true"` but Tab can leave the dialog while it's open (only initial focus + Esc are handled). | `_openSwapDrawer` |
| A5 | **Low** | No arrow-key navigation among options (buttons are Tab-able, so keyboard works, just slower). No `aria-selected`/result-count announcement. | `_renderSwapOptions` |
| A6 | **Info** | Category-prefix fallback is heuristic — two unrelated categories sharing a prefix can collide (e.g. `Cook` vs `Cook & Hydration`). Acceptable; note it. | `_getSwapAlternatives` |

---

## 2. Surface B — Logic Tuner modal

### 2.1 How it works

- Entry: Gear Logic Manager rule row ("tune") → `openLogicTuner` / `editLogicRuleWithLayer` → `window.openLogicTunerModal(...)` (routed through `window.parent` for iframe contexts).
- Mounts via the **canonical shared-modal** (`globalShowSharedModal({id:'smc-logic-tuner'})`) with a cloned `<template id="logic-tuner-body">` — a proper Phase-56 migration (no more static overlay).
- Content: **Current vs New Override** compare cards, a search input (`search-input-canonical`), an alternatives **table** (name / category / temp range / weight, sortable headers, 🪶 lightest mark), a ✨ magic button (auto-select lightest), Save/Cancel footer.
- Data: `getRichLibrary()` (cached full gear library, else `getGearLibraryFull` RPC). Search filters name/brand/category; relevance score adds type/section/activity/temp/name-token buckets; default sort = relevance, then weight.
- Save: writes `LOGIC_OVERRIDES` in `globalPreferenceManager`, RPC `updateGearOverride`, postMessage `UPDATE_ROW` to the manager iframe, invalidates the logic cache, soft-updates the app. Add-mode supports multi-item rules (`+`/`,`/` or ` delimiters).
- i18n: `logic.tuner.*` keys exist for the main strings (en/es).

### 2.2 Strengths

- Genuinely useful UX: compare cards, sortable table, temp badges, lightest feather + magic button — far better than the old single-value picker.
- Correctly migrated to the shared-modal contract (id, loading template, focus defer, stack semantics, Esc LIFO).
- Save pipeline is complete and defensive (loading state on the button, failure toast, cache invalidation, soft update).
- Weight values are grams consistently; unknown weights degrade to `-` + feather logic.

### 2.3 Issues (by severity)

| # | Severity | Issue | Location |
|---|---|---|---|
| B1 | **Critical** | **XSS — inline `onclick` with interpolated, user-controlled gear names.** The alternatives table rows are built with `tr.innerHTML` containing `onclick="editGearElement('${cleanItem}', event)"` where `cleanItem = alt.name.replace(/'/g, "\\'")`. A gear name containing `"` (or `&`, backtick, newline) **breaks out of the attribute** → DOM XSS. Gear names are user-controlled closet data. Violates AGENTS.md §3.6 / §5.3. Must be replaced with DOM-built rows + `addEventListener` (or a real escaping helper that handles attribute context). | `renderAlternativesRows` |
| B2 | **High** | **XSS — unescaped `innerHTML` with gear/trip values.** (a) `tuner-context-display` interpolates `${activeActivity}` + `${range}` (trip data) into `innerHTML`; (b) `curEl.innerHTML = `${currentBrand}${enrichedCurrent.name}`` (gear name from closet); (c) `updateNewPreview` `el.innerHTML = `${brandSpan}${enriched.name}``. Any of these with a crafted name → DOM XSS. All need the project's escaping (prefer `textContent` where no markup is required). | `openLogicTunerModal`, `updateNewPreview` |
| B3 | **Med** | **Search haystack is narrower than the canonical closet search** — matches name/brand/category only; the Gear Closet's `_searchHaystack` also covers **tags** (and description in the legacy manager). A user searching `rain` or `insulation` (tag words) gets different results in the tuner vs the closet. | `filterGearAlternatives` |
| B4 | **Med** | **Selected-row highlight can miss branded items** — `selectAlternative` matches `td span:nth-child(2)`; with a brand present the name is the 3rd span → highlight doesn't apply. Cosmetic but visible. | `selectAlternative` |
| B5 | **Low-Med** | **Dead code** — `getSimilarGearItems()` (name-keyword matcher, ~40 lines) has zero callers. Either wire it into the relevance pipeline or delete it. | `getSimilarGearItems` |
| B6 | **Low** | **Mixed i18n** — static template strings are hard-coded English ("Tune Gear Suggestion", "Swap Item Alternative", "LOGIC TUNER", "Loading…", "Current"/"New Override", sort headers); only some strings have `logic.tuner.*` keys. New/edited user-facing strings must get en+es per AGENTS.md §5.5. | template + `renderAlternativesRows` |
| B7 | **Low** | **Relevance buckets depend on fields that may not exist in the library shape** — `bestForActivity`, `bestForTemp`, `description` drive +25/+10/+10 buckets; verify `getGearLibraryFull` returns them, or the score silently under-weights. | `calculateRelevanceScore` |
| B8 | **Info** | **Legacy architecture** — 1,498-line file, global functions (`window.openLogicTunerModal`, `globalToggleTunerFullscreen`, `autoSelectBestAlternative`, `saveLogicTunerChanges`, `updateNewPreview`, `filterGearAlternatives`), inline `onclick`/`oninput`/`onkeydown` everywhere, template cloning. Per AGENTS.md §4.6, new work should not add to this pattern — when touched for B1/B2, prefer moving to an ESM module with event delegation. | whole file |
| B9 | **Info** | Add-mode duplicate check is case-sensitive (`selectedItem === currentItem`) — `Sun Hoody` vs `sun hoody` slips through as a "new" token. Minor. | `saveLogicTunerChanges` |

---

## 3. Surface C — Quick-add search (gear pack)

### 3.1 How it works

- Rendered by `_buildQuickAddBar()`: canonical search input (`.gp-qa-input.search-input-canonical`), clear pill, dropdown results.
- Matching: inline `filter` over `_getAllClosetItems()` by **name or category** substring, top 6, row = icon + name + category + weight + `+ Add` button.
- Add: `_addItemToPack` (shared with the owned-match rec path) — inserts at the top of the category, marks packed in `td_gear_checklist`, re-mounts, toasts "✓ Added to Pack".
- Clear button, focus refill on ✚ (group header), Esc/hidden handling — wired in the delegated click handler + mount.

### 3.2 Strengths

- Already uses the canonical search input + clear pill (this session's fix).
- Rows reuse the `.gp-item` row contract; names are escaped (`_esc`).
- Add path is shared with the rec-pack path (single source of truth).

### 3.3 Issues

| # | Severity | Issue | Location |
|---|---|---|---|
| C1 | **Med** | **False success toast for already-packed items** — `_addItemToPack` skips insertion when the name is already in the pack (dup check) but still writes packed state and toasts "✓ Added to Pack". Should surface a distinct state (disable the Add button / "In pack" label / "Already packed" toast). | `_addItemToPack` + `renderQaResults` |
| C2 | **Med** | **Same demo-closet exposure as the swap drawer** — demo items appear in results when the closet is empty, with no notice (same fix as A1). | `_getAllClosetItems` consumer |
| C3 | **Low-Med** | **Haystack parity again** — name/category only; canonical closet search covers name/brand/category/tags. | `renderQaResults` filter |
| C4 | **Low** | **No keyboard path** — Enter on the input does nothing (no first-result select / submit); result rows are `div`s (only the Add button is a real button). | mount wiring |
| C5 | **Info** | Fixed 6-result cap, no sort control (fine for an inline dropdown — note only). | `renderQaResults` |

---

## 4. The unification question — "quick search as swap candidates"

### 4.1 What's actually being asked

Today a user who wants to swap has **two unrelated search-like surfaces**: the drawer (5 auto candidates, no typing) and the quick-add bar (type-to-search, add-only). The tuner has a third. The user's instinct is right: the quick-search pattern is the natural way to find swap candidates.

### 4.2 Options

**Option 1 — Add search to the swap drawer (recommended, P2a).**
Keep the drawer as the swap surface, add a canonical search input at its top. Reuse one shared matcher (name/brand/category/tags) against the same closet, show the existing icon/name/category/weight/**delta** rows, keep "already packed" excluded, keep the 5-candidate auto-scope when the input is empty. Smallest change, immediate value, no new surface.

**Option 2 — Reuse the quick-add bar as the swap entry (not recommended as-is).**
Opening the swap with the existing bar focused is cute, but the bar is "add to pack" semantics (category-insert + toast) while swap needs source-replace semantics (delta vs source, worn-state migration, ghost cleanup). Overloading it creates two behavior modes in one input — worse than Option 1.

**Option 3 — Full unification: one shared `ClosetPicker` component powering all three (architecture direction, P2b).**
Extract from `GearPackWidget`:
- `searchCloset(items, query)` — the canonical haystack matcher (name/brand/category/tags), single source of truth.
- `renderCandidateRow({icon, name, category, weight, delta?, packed?, action})` — one row contract for quick-add, swap, and (eventually) tuner.

Then the drawer and quick-add both use it; the tuner's `filterGearAlternatives` calls the same matcher but keeps its table + sort + temp badges + override semantics. This is the right long-term shape — it fixes C3/B3/A3 (haystack parity) and C1 (packed state) in one place.

### 4.3 My recommendation

**Do 1 now, 3 as the direction, never 2.**
- P2a: search input inside the swap drawer reusing the shared matcher (extract `searchCloset` as the first shared primitive — it's a pure function, trivially unit-testable).
- P2b: convert the quick-add and tuner to the same matcher; unify the candidate row where the surfaces agree.
- Keep tuner ≠ drawer: the tuner's value is rule-override context (compare cards, temp ranges, relevance), the drawer's is pack context (delta vs source, worn/packed migration). Sharing the picker primitives gives consistency without forcing one UI onto both.

---

## 5. Phased fix plan

### P0 — Security (do first, regression-test each)
- [ ] **B1** Rebuild tuner alternative rows with DOM + `addEventListener` (no interpolated inline handlers). Regression: gear name containing `"`/`'`/`<`/backtick renders inert.
- [ ] **B2** Escape all `innerHTML` interpolations in the tuner (context display, current-item, new-preview) or switch to `textContent`; add an XSS regression test (per AGENTS.md §6.2).

### P1 — Correctness & UX bugs
- [ ] **A2** Swap delta for recommendation rows uses `_typicalWeight` (matches the displayed `~280 g`).
- [ ] **C1** Quick-add: already-packed items show "In pack" (disabled/check state); toast only on a real add.
- [ ] **A1 + C2** Demo notice (`.gp-wx-demo`-style) when swap/quick-add candidates come from the demo fallback list.
- [ ] **B3 + C3** Shared haystack = name/brand/category/tags (extract `searchCloset`); apply to quick-add + tuner.
- [ ] **B4** Selected-row highlight keyed off the row's `data` instead of span position.
- [ ] **B5** Wire or delete `getSimilarGearItems`.

### P2 — Unification (the "quick search for swap candidates" ask)
- [ ] **A3** Search input in the swap drawer (Option 1) using `searchCloset`.
- [ ] **A4/A5** Focus trap + arrow-key navigation + `aria-selected` for the drawer.
- [ ] Extract `renderCandidateRow` shared by quick-add + drawer (P2b direction).

### P3 — Polish
- [ ] **B6** en/es for the tuner's hard-coded strings.
- [ ] **B7** Verify/enrich the library shape so activity/temp relevance buckets fire.
- [ ] **B8** Move the touched tuner code toward ESM + event delegation as part of the P0 rework.
- [ ] **B9** Case-insensitive add-mode duplicate check.

---

## 6. Open questions (for you to complete)

1. **Swap drawer scope:** should the drawer's search replace the auto-5 entirely, or show auto-5 when empty and search results only when typing? (I lean: auto-5 when empty.)
2. **Swap out-of-category:** currently falls back to any-category when the source category has no candidates. Keep, or show an explicit "no matches in this category" empty state + search?
3. **Tuner match quality:** is the current relevance ordering (type > activity > temp > name-token) the right priority, or should temp/activity outrank type?
4. **Demo strategy:** for the demo-closet candidates, reuse the weather demo notice verbatim (yellow, click → API keys) or a softer "sample items" tag on the rows?
5. **Add-mode tuner:** is the multi-item `+`/`,`/` or ` token model still desired, or should add-mode pick one item per rule like edit-mode?

---

*This document pairs with `docs/gear-pack-widget-flow.md` (widget flow) and `docs/gear-logic-manager-business-logic.md` (logic manager).*
