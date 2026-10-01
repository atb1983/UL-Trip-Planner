# Pack advice card + distribution relocation — AUDIT SPEC (2026-09)

**What this is:** the pre-implementation change list, written so a reviewer can
audit the work against something concrete rather than against a plan narrative.

**Status:** NOT IMPLEMENTED. No source file has been changed for this work. This
document describes what *will* change.

**Design + rationale:** [`gear-pack-card-relocation-plan-2026-09.md`](./gear-pack-card-relocation-plan-2026-09.md)
**Visual reference:** [`proposal/pack-advice-card.html`](../proposal/pack-advice-card.html)

**How to use this document:** §3 is the per-site change list — check each row
against the implementation. §4 is the invariant list; those are the things that
must still be true afterwards, and each has a verification. §5 is the i18n keys
that must exist in both locales. §6 is the gates to run. §7 is what I could not
decide and needs a human.

---

## 1. Scope

**In:** a new collapsible "Pack advice" card on the AT side stack; Category
Distribution leaving that stack for the Edit Pack modal's summary segment; the
weight share moving onto the pack's own category headers; deletion of the
cross-panel category highlight and the two coupled repaints that existed only to
service it.

**Out:** dead-weight advice (the modal's `deadweight` segment owns it); a fourth
"comfort" strategy mode (copy maps onto `recommended`); any change to the
requirement ladder, the catalog, or `strategyPlan`; the weather transport fix
(`weather-live-fetch-unreachable-2026-09.md`).

## 2. New files

| file | contents |
|---|---|
| `src/views/widgets/GearAdviceWidget.mjs` | the card: mode-aware body, collapsible head, all three states |
| `src/views/widgets/GearAdviceWidget.tests.js` | behavioural tests, mutation-proved |
| i18n keys | see §5 |

## 3. Per-site change list

### 3.1 `src/views/ActiveTripView.mjs` — mount

- **Site:** `atMountGearSideWidgets()`, the `at-side-category-content` block (`:13719`).
- **Now:** `document.getElementById('at-side-category-content')` → `window.mountGearCategoryWidget(gcSlot)`.
- **After:** mount `GearAdviceWidget` into the advice slot instead. The
  distribution mount is removed.
- **Invariant:** idempotent — the function runs on every reveal and must skip an
  already-populated slot, or rapid tab-switching resets card state (that is why
  the comment above it exists).

### 3.2 `src/views/ActiveTripView.html` — host + collapse rule

- **Site:** the `#at-side-category-content` host element, and the collapsed-state
  rule at **`:7464`**:
  `.at-side-collapsible.collapsed #at-side-category-content .gc-card > *:not(.gc-head)`
- **After:** host removed; rule removed **with the card**. The advice card gets
  its own collapse rule keyed on **its own** id.
- **Invariant:** `.at-side-collapsible` collapse behaviour is unchanged for the
  weight card next to it (`:7466`). Delete the wrong rule and the neighbouring
  card silently stops collapsing.
- **Caution:** this file has another session's uncommitted work. Touch only these
  two things; stage nothing else from it.

### 3.3 `src/views/widgets/GearPackWidget.mjs` — delete the highlight

- **Site:** `:4640-4657`, inside the `.gp-group-h` click handler.
- **Now:** after toggling the group, it resolves
  `#at-side-category-content [data-gc-cat="…"]` and adds `.gc-row-highlight` for
  1400 ms plus `scrollIntoView`.
- **After:** deleted. The category-header share (§3.6) replaces it permanently.
- **Invariant:** the group **collapse toggle itself stays.** Only the highlight
  goes. The handler is shared by the click and the keyboard path.

### 3.4 `src/views/widgets/GearPackWidget.mjs` — drop one coupled repaint

- **Site:** `_refreshSideWidgets()`, `:2083-2088` — the
  `#at-side-category-content` → `mountGearCategoryWidget` call.
- **After:** removed (its target no longer exists there).
- **Invariant:** the **weight** repaint immediately above it (`:2083`) stays. The
  pack must still repaint its weight card on every tick — it is what keeps the
  weight breakdown live after an Apply from the new card.

### 3.5 `src/views/widgets/GearWeightWidget.mjs` — same

- **Site:** `_refreshSideAndPack()`, `:618-624`.
- **After:** the category branch removed; the weight branch and the
  `slot-gearpack-at` branch stay.
- **Invariant:** `_refreshSideAndPack` is the path that repaints after a **weight
  edit, worn toggle and confirm**. Removing the wrong line here is the failure
  mode where a stale number survives an edit.

### 3.6 `src/views/widgets/GearPackWidget.mjs` — the replacement share

- **Site:** the `.gp-group-h` renderer (CSS at `:5832`).
- **After:** the header states the category's share, e.g. `Clothing · 1.2 kg · 34%`,
  in every mode.
- **Invariant:** the number comes from `gearRowWeight` / the distribution model
  the engine already computes — **never** a local total. `gearRowWeight` exists
  because a placeholder row once read `0 g` and took the card's whole total to
  zero, rendering `Cook & Hydration 3 0g 0%` on a fully packed trip.
- **Also:** this is the line that must survive the no-rebuild contract — a
  rebuilt header restarts the card's animation on every pack tick.

### 3.7 `src/views/widgets/GearPackRender.mjs` — the distribution's new home

- **Site:** the read-only **summary** render (same pass that already computes
  `delta = _strategyModeDelta(...)` at `:834`).
- **After:** a distribution section, rendered in `summary` mode **only**.
- **Invariants:**
  - **Summary mode only.** The modal re-mounts its canvas per mode
    (`GP_EDIT_SEG_MODES`). Rendering it in `edit` mode publishes a distribution
    computed from a half-ticked checklist.
  - **No-rebuild.** This card's `GearCategoryWidget` is the reference
    implementation for patch-don't-rebuild. `GearCategoryWidget.norerefresh.tests.js`
    counts `innerHTML` writes and node identity — that suite must be extended to
    cover the new render path, not just the old host.
  - **The sheen.** `.gc-card` carries an `::after` sheen; a fresh node restarts it.

### 3.8 `GearAdviceWidget.mjs` — the card body

Mode-aware, per the mode's own semantics:

| mode | body | writes? |
|---|---|---|
| `manual` | swap list (`_strategyModeDelta` → `dropped` / `added` / `dwG`), per-swap **Swap** | yes, 2 named rows |
| `recommended` | "Show recommendations" — **must write nothing** | no |
| `ultralight` | "Add all to checklist" + names the rows it drops | yes, wholesale rebuild |

## 4. Invariants that must survive

1. **The card reads; it never recomputes.** Every figure from an existing owner:
   `_strategyModeDelta`, `gearRowWeight`, `gearPackChecklistProgress`,
   `_recTier`, `gearTriggerBadges`. *Verify:* the card contains no arithmetic over
   packed items; no second total anywhere.
2. **Tiers come from `_recTier` (`GearPackCore.mjs:1819`), words from
   `gearTriggerBadges` (`:3063` → `GearKit.triggerBadges`).** `recommended`
   → "Needed", `optional` → "Suggested". *Verify:* mutation — hardcode one tier
   in the card and the parity/self-test must fail.
3. **`recommended` still writes nothing.** No checklist row, no ghost, no worn
   state. *Verify:* a test that taps "Show recommendations" and asserts the
   checklist is byte-identical afterwards.
4. **Ultralight's rebuild is unchanged.** *Verify:* the existing pack-mode tests
   still pass untouched.
5. **One undo slot.** See §7.1 — this is the highest-risk item.
6. **Every write goes through `gearPackChecklistMutation`.** No raw
   `_getPackedState()` / `_setGhostPacked()` pair, no `_packedKeyHas` against a
   raw map. *Why:* the pack list is keyed by the item's **own name**, so a raw
   `map[name] === true` read reports a ticked item as unpacked whenever the
   stored key is decorated or case-variant. Two surfaces carried that bug.
   Enforced by `npm run audit:gear-storage-ownership`.
7. **One strategy owner.** Both the chip and the card write through
   `_gearMode()`; neither keeps a private copy. *Verify:* changing the mode in
   either surface repaints the other.
8. **Collapse is the shared toggle.** `wireCardToggle` + `.br-card-toggle`, own
   key `td_pack_advice_expanded`, **missing key = expanded**, wired on every
   build, never re-wired over a patched card. A second owner or local CSS copy
   fails `src/styles/styles.tests.js` rule 10.
9. **Weather-derived advice announces fallback.** Until the transport is fixed,
   `_weatherContext` is the fallback; the card must say so. *Verify:* force
   `isDemo`/fallback and assert the banner.
10. **Accessibility:** 44×44 targets, `aria-expanded` on the head, accessible
    names on icon-only controls, `prefers-reduced-motion`. Emoji presentation
    gate clean (`audit:emoji-presentation`).
11. **No new `window.*` writer.** A new global needs an owner and a
    `window-namespace` baseline entry, or `audit:global-ownership` fails.

## 5. i18n keys (EN + ES, both required)

- Card title; the three mode sub-labels.
- Tier labels: "Needed" / "Suggested".
- Actions: "Apply these N swaps", "Swap", "Show recommendations",
  "Add all to checklist", "Preview first", "Dismiss".
- Empty states: "Nothing packed yet", "Nothing worth swapping" + their bodies.
- Weather fallback banner + "Why am I seeing fallback data?".
- The trigger reason words come from `GearKit.triggerBadges`; confirm those are
  translated, since the card will print them beside an already-localised label.

## 6. Gates to run

```bash
npm run lint
npm test                                    # GearPackWidget + ActiveTripView + new suite
npm run audit:uikit
npm run audit:gear-parity
npm run audit:gear-storage-ownership
npm run audit:emoji-presentation
npm run audit:global-ownership
npm run check:include-names
npm run build && npm run check:public-freshness
```

Known unrelated baseline: `src/panels/panel-content.tests.js` has 3 pre-existing
failures. Do not attribute them to this work.

## 7. Needs a decision before implementation

**7.1 One undo slot, two mutation sources — the real blocker.**
`_capturePackSnapshot()` (`GearPackCore.mjs:1104`) runs on every mutation, and the
strategy row pairs `_setPackPreApply()` / `_hasPackPreApply()` /
`_restorePackPreApply()` with an **"↩ Undo last apply"** button
(`GearPackWidget.mjs:888-892`). So:

- An immediate Apply from the card **must** call `_setPackPreApply()` before its
  write, or the user gets an un-undoable mutation and the existing Undo restores
  the wrong thing.
- Worse: **one slot, two writers.** The card and the strategy row would compete
  for it, and the last write wins.

*Options:* (a) a single undo stack keyed by source; (b) the card's actions route
through the strategy row's apply path so there is exactly one undo; (c) the card's
destructive action (Ultralight rebuild) reuses the existing undo, and the
low-stakes per-swap apply does not offer undo at all. **(b) is the smallest and
keeps one owner — recommend it.**

**7.2 Does Apply need a confirm?** Decision recorded is *immediate*. That is one
undo away at best; with §7.1 unresolved it may be zero. Re-test on a real 16-item
checklist.

**7.3 Two strategy controls.** The chip stays in the pack and the card also
changes the mode. Acceptable (one writer, two controls) but the card's chip
must reflect a mode changed elsewhere and vice versa — see invariant 7.

## 8. Reviewer sign-off

- [ ] §3 — every row implemented as written, no extra sites touched
- [ ] §4 — all 11 invariants verified (not asserted in prose)
- [ ] §5 — EN **and** ES present
- [ ] §6 — gates green, panel-content baseline unchanged
- [ ] §7.1 resolved before any write path ships
- [ ] `GearCategoryWidget.norerefresh.tests.js` extended to the summary path
- [ ] nothing in `public/` hand-edited; build re-run
