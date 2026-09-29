# Gear Checklist & Gear Pack — Active-Trip Consistency Audit

**Status:** findings audited, eight fixes landed (G1–G8), four open items scoped (O1–O4).
**Scope:** what the *gear pack* actually is during an Active Trip — the packing
checklist, the Item that count it, every surface that displays or mutates it,
and every persistence key involved.

This document describes what ships today. It is written for the next person who
touches a gear surface, so it leads with the storage/contract map and then lists
defects with their evidence.

---

## 1. Why this audit exists

The gear pack is the most-duplicated domain in the app. Packed-state is read by
at least **fifteen** modules, written by **four**, and summarised by **six**
different "how packed is it?" computations that were independently written
(several with different inputs). Nothing in the tree recorded which surface owns
what, so the surfaces drifted.

The user-visible symptom class: *the same trip reports different pack numbers on
different screens, and some screens report a **different trip's** numbers.*

This document counts the domain one way; `docs/gear-surface-inventory.md` counts
it another, and the two numbers do not replace each other. This section counts
**code readers** of packed-state — fifteen modules, four writers, six
independently written "how packed is it?" computations. The inventory counts
**places the answer is printed**: ten statements of the packed/total pair across
its S1–S8. One reader can print in three places, and one printed pair can be fed
by three readers, so a surface can be doubled in one count and single in the
other without either being wrong. Section 2's table carries that document's
S-number per surface for exactly this reason.

---

## 2. Surfaces in this audit

| Surface | File | Where it renders | Mode | Job (inventory) |
|---|---|---|---|---|
| Gear Pack card — interactive checklist (S1) | `src/views/widgets/GearPackWidget.mjs` | AT focus grid `#slot-gearpack-at` (gear step), Dashboard `#slot-gearpack` | editable | plan/pack |
| Gear Pack card — **v2** summary, AT only (S1) | same widget, `_mountGearPackSummary` + `_gpSummaryV2` | AT focus grid `#slot-gearpack-at`, once packed is confirmed | read-only | report (packing completeness) |
| Gear Pack card — **v1** summary (S1) | same widget, `_mountGearPackSummary` | Dashboard `#slot-gearpack`, `#ov-secondary-grid` / `#dw-secondary-grid` | read-only | report |
| Gear Pack card — mini reading (S1) | same widget, `gpMiniPreviewHtml` / `gpMiniReading` | any widget slot in the registry's `mini` state | read-only | report |
| Gear Pack full panel (S4) | `src/views/widgets/GearPackFullWidget.mjs` | AT inspector (rail tab `gear-checklist`) | editable | plan/pack — the only PDF export path |
| Gear Pack **Edit Pack** modal (S2) | `GearPackWidget._openEditPackModal` + `GearPackEditModal.mjs` | body-level overlay from the rail tab / stepper chip / ✏️ Edit Pack / the hero gear chip | editable | plan/pack + gate + audit |
| Gear Pack logic + data access | `src/views/widgets/GearPackCore.mjs` | imported by the widget (+ Gear Weight) | — | owner of every storage seam (§3) |
| Gear Pack HTML builders | `src/views/widgets/GearPackRender.mjs` | imported by the widget | — | shared renderers (S1, S5, S6) |
| Gear Weight card (BPW + progress + Pack All/Confirm) (S3) | `src/views/widgets/GearWeightWidget.mjs` | AT side panel `#at-side-weight-content` | editable | report + gate |
| Category Distribution card (S3) | `src/views/widgets/GearCategoryWidget.mjs` | AT side panel `#at-side-category-content` | read-only | report |
| Hydration & Nutrition card (S3) | `HydrationTrackerFull` (mounted in the gear side panel) | AT side panel `#at-side-hydration-content` | editable | plan/pack — it owns the pack's derived water/food rows |
| **Pack Weight** inspector panel | `src/views/widgets/PackWeightSummaryFullWidget.mjs` | AT inspector `#at-insp-pack-weight` | read-only | report |
| Pack Weight dashboard card | `src/views/widgets/PackWeightSummaryWidget.mjs` | Dashboard | read-only | report |
| Pack Summary modal (S5) | `GearPackRender._buildPackSummaryModalHtml` | from the pack card's progress bar, the Gear Weight card and the Gear Optimizer | read-only | report — the only off-device path |
| AT wrap-up "Gear & Audit" card (S6) | `src/views/ActiveTripView.mjs` | wraphub | read-only | audit |
| Trip Dialer companion (S7) | `src/components/TripDialerCompanionCard.mjs` | dashboard / briefing sidebar | read-only | gate |
| End-of-day camp setup checklist | `js/camp-checklist.mjs` | appended inside the Gear Pack card (overnight only) | editable | plan/pack |
| Rail gear tab status (S8) | `src/shell/chrome/RailMounts.mjs` (`_readGearPackRailStatus`) | left rail `data-pack-status-for="gear-checklist"` | read-only | report |
| AT gear CTA + caution copy + hero chips (S8) | `src/views/ActiveTripView.mjs` (`atGearPackCounts`, `atGearPackedRatio`, `atGearPackCautionText`, `atGearToolStatus`, `at-hero-gear-packed`) | AT deploy row / stepper chip / hero row | read-only | report — the `20/68` report lives here (F6) |

---

## 3. Storage map

| Key | Owner | Shape | Writers | Notes |
|---|---|---|---|---|
| `td_gear_checklist` | Gear pack (packed state) | `{ [itemName]: true \| false }` | `GearPackCore._writeChecklist` (canonical seam), AT deployed-mount seeds `'{}'` for a fresh session | **The** packed-state key. Key *presence* wins, even `'{}'` (so Clear packed can't be resurrected by the plan snapshot). Legacy array-of-names shape is still healed on read. |
| `td_gear_packed_missing` | Gear pack | `{ [name]: { cat, wt } }` | `GearPackCore._setGhostPacked` | "Ghost packed" — packed straight from a recommendation without a closet entry. |
| `td_gear_pack_weight_overrides` | Gear pack | `{ [name]: grams }` | `GearPackCore._setWeightOverrides` | Inline weight edits for this pack only. |
| `td_gear_worn_state` | Gear pack | `{ [name]: true }` | `GearPackWidget` (row toggles); cleared by `GearPackCore._clearTripScopedPackState` | Worn-vs-carried split (drives BPW/worn weight). **PER-TRIP — decided and fixed 2026-09-29** (§11.3): a fresh trip starts with nothing marked worn. Cleared by `GearPackCore._clearTripScopedPackState()`, reached through the `gearPackChecklistProgress.clearTripScoped()` / `resetTripPack()` bridge, and the key is now named in `AT_ACTIVE_TRIP_KEYS`. Before this the row claimed a teardown that did not exist and NO code removed the key, so a new trip inherited the previous trip's split. |
| `td_gear_used_state` | Gear pack / dead-weight audit | `{ [name]: bool }` | `GearPackWidget` | Post-trip "did I actually use it" audit; read by Summary/AT Full. |
| `td_gear_pack_strategy` | Gear pack | string (`manual` / `recommended` / `ultralight`) | `GearPackWidget` | **The pack's MODE, and engine input** — it is the `mode` argument to `GearKit.strategyPlan`, so it selects which plan the checklist projects: the list's universe, whether `_detectMissingMandatory` runs at all, and every row's REQUIRED/RECOMMENDED tier. `'balanced'` is the legacy spelling of `recommended`. Switching it writes NOTHING into the pack on purpose (a mode is not a pack action). Per-DEVICE, never cleared by a trip teardown. Full contract: engine doc §16. |
| `td_gear_pack_auto_apply` | Gear pack | bool (absent = off) | `GearPackWidget` (planned) | The opt-in "keep me up to date" flag: re-applies the plan's items when `_tripPlan`'s inputs change. **ADD membership only** — it may add items, never tick them and never remove a hand-added row, and its state must be visible whenever it is on. Deliberately NOT `htfp_pack_mode`, which is the hydration tracker's unrelated AUTO/MANUAL. Not implemented yet (engine doc §16.7). |
| `td_gear_pack_snapshot` | Gear pack | `{ v, ts, items, layers, alts }` | `GearPackCore._capturePackSnapshot` | Drift baseline for the "gear closet changed since you packed" toasts. |
| `td_active_trip_confirm_state` | Active Trip | `{ weatherConfirmed, packedComplete, hazardsAcknowledged, hazardFingerprint, tripState }` | `atSaveConfirmState` / `GearPackCore._persistConfirm` | `packedComplete` is the "gear confirmed" gate. |
| `td_camp_checklist` | Camp routine | `{ [taskKey]: bool }` | `js/camp-checklist.mjs` | End-of-day setup ticks. |
| `td_gear_wx_banner_fold` | Gear pack | bool | `GearPackWidget` | Weather banner fold — pure view state. |
| `td_gear_closet` | Gear closet (app-wide) | array of items | closet surfaces | The pack's fallback list when no plan is in memory. |
| `gear_checklist_state` | **legacy** | array | — | Pre-`td_gear_checklist` key; only ever removed now. |

### 3.1 The one rule that matters

**A checklist entry only counts if the item is in the canonical pack list.**

The canonical pack list is `_getGearItems()` in `GearPackCore.mjs`:

```
planned trip list (window.lastApiResult.totalList)  ∪  owned closet (td_gear_closet)  ∪  ghost-packed rows
```

deduped by normalized name. With no plan in memory (which is exactly the Active
Trip — see §4), the list is the owned closet. Every count surface must use it.

---

## 4. Why the Active Trip is the fragile context

`atDeriveTripState()` explicitly nulls the plan cache when a fresh draft
supersedes a completed trip:

```js
window.lastApiResult = null;          // ActiveTripView.mjs (~:2765)
```

The same null-out runs in the AT teardown (`atClearActiveTripState`). So during
an Active Trip:

* `window.lastApiResult.totalList` is **absent** — any surface that reads only
  that list sees an empty pack;
* the closet is the pack list for Gear Pack, Gear Weight and the rail badge;
* a checklist from a *previous* trip can still be in `td_gear_checklist` unless
  the teardown/fresh-trip resets ran.

That combination is what produced every bug in §5 that matters.

---

## 5. Findings

### 5.1 Fixed

#### G1 — Edit Pack foot showed `0/0` during an Active Trip
`GearPackWidget._computeFootProgressCardArgs()` built its counts from
`window.lastApiResult.totalList` alone. On the AT that list is null, so the
progress card read **“⚠️ Confirm gear packed (0/0)”** while the checklist body
right above it listed the closet's items.
**Fix:** count against `_getGearItems()` — the same list the body, the Gear
Weight card and the AT CTA use.

#### G2 — Edit Pack “Pack All” wrote an EMPTY checklist
`_wireEditModalFootButtons` sourced the same (null) plan list, so `Pack All`
persisted `{}` — it silently *wiped* the pack instead of filling it. Nothing
told the user: the checklist simply appeared to untick.
**Fix:** same canonical list. A user can no longer destroy their pack from the
one control labelled “Pack All”.

#### G3 — The Edit Pack modal opened with the wrong foot
`_openEditPackModal()` never called `_renderEditModalFoot()`, so the modal opened
on the **EDIT PACK** segment with the template's generic “💾 Update Pack”
button — no progress card, no Pack All / Unpack All / Confirm. The progress card
only appeared after the user switched to another segment and back.
**Fix:** render the edit-mode foot on open (still a no-op when the shared
progress-card builder isn't loaded, in which case the default foot is correct).

#### G4 — AT “Pack Weight” inspector reported an empty pack
`PackWeightSummaryFullWidget._getItems()` returned `[]` unless
`lastApiResult.totalList` existed → every stat read `0.0 kg` in the Active Trip,
while the Gear Weight card beside it showed the closet's real numbers.
**Fix:** mirror the canonical list (planned ∪ closet ∪ ghosts) and inject
ghost-packed rows, exactly as Gear Weight does.

#### G5 — Rail badge counted a previous trip's checklist as this trip's pack
`_readGearPackRailStatus()` had two problems:

1. its first branch probed `window.atGearPackedRatio` — a function **never
   exported** by `ActiveTripView`, so the `typeof` guard always failed and the
   branch was dead code;
2. with no plan list (the AT) it fell back to counting **raw
   `td_gear_checklist` keys**, i.e. leftover keys from a previous trip, and
   reported “Packed”.

**Fix:** count against planned ∪ closet ∪ ghosts, healing the legacy array
shape first; keep the raw-key behaviour only for the genuinely context-less
case. The dead probe is gone.

#### G6 — Stepper chip let stale keys inflate the count
`atGearPackCounts()` counted raw checklist keys, so the confirmed-gear chip
(“Packed ✓ · N packed · M left”) could read **“3 packed · 0 left”** for a pack
containing one real ticked item plus two keys from an earlier trip — while
`atGearPackedRatio()` (the CTA/caution path) said something else entirely.
**Fix:** prefer the canonical union count (packed clamped to total), falling
back to the raw-key counts only when no list is resolvable.

#### G7 — Legacy array-shaped checklist was never healed in place
Five readers healed a legacy array-of-names into a map on the fly, each slightly
differently (one counted the array length as “unpacked”). Nothing wrote the
normalized shape back, so the legacy form round-tripped forever.
**Fix:** `_getPackedState()` persists the normalized map on first read (direct
`localStorage` write on purpose — `_writeChecklist` would invalidate the gear
confirmation as a side effect of a *read*).

#### G8 — Camp checklist survived into the next trip
`td_camp_checklist` (end-of-day routine ticks) was not in the active-trip key
set, so a finished trip's fully-ticked camp routine reappeared on the next trip
— contradicting the “fresh trip, fresh checklist” rule the pack checklist
already follows.
**Fix:** cleared by the AT teardown, by the dashboard teardown fallback list, by
the new-trip reset in the designer wiring, and by the fresh-session seed.

### 5.2 Open — recommended follow-ups

#### O1 — CLOSED (2026-09-13) — Two writers bypassed the canonical checklist seam
`td_gear_checklist` is documented as written through
`GearPackCore._writeChecklist()`, which also **invalidates the gear
confirmation** (`packedComplete → false`) and announces
`td:gear-closet-changed`. Two surfaces write the key directly:

| Writer | Effect |
|---|---|
| `TripDialerWidget.mjs` (~:3834, the “Pack” quick action) | sets every existing key to `true`, no invalidation; **does nothing at all** when the key is absent (so “pack all” is a silent no-op on a fresh trip). |
| `HydrationTrackerFullWidget._writeGearChecklist` (~:373) | packing derived Water/Food/Electrolyte rows does not invalidate the confirmation. |

Result: a pack can change *after* “Gear Confirmed ✓” while the trip stays
confirmed, and the AT gear step never re-opens.

**Recommended:** route both through one seam. The widgets are ESM, so importing
`_writeChecklist` from `/js/widgets/GearPackCore.mjs` is available to them;
`HydrationTrackerFullWidget` is a classic script, so it needs the same module
either converted or given an existing (not new) sanctioned bridge. Do **not**
add a new `window.*` bridge for this.

#### O2 — CLOSED (2026-09-13) — Two different “UL target” numbers in the same inspector
| Surface | Target | Measured quantity |
|---|---|---|
| Gear Weight card (`GearWeightWidget`) | **4.5 kg** | base *carry* weight (worn + consumables excluded) |
| Pack Weight panel (`PackWeightSummaryFullWidget` / `GearLogicCore.UL_TARGET_GRAMS`) | **5.0 kg** | *total* packed weight |

Both are labelled “UL target”, and both are visible at once on the Active Trip,
so they can disagree (“Under UL target” next to “Over UL target”). The tile
labels conflict too: “Base Wt” = carry only in one, “Base weight” = everything
packed in the other.

This is a **product decision** (which target is canonical for a UL app — 4.5 kg
carry, 5 kg total, or a per-trip derived target from the pack's own weight), so
it was not changed here. Record it, pick one, and make the other surface read it.

#### O3 — CLOSED (2026-09-13) — Dead divergent counters
* `atHydrateGearFocusCard()` (`ActiveTripView.mjs` ~:8445) has **no call site**
  and no `#ov-gear-card` element in any template. It is a fifth gear-counter:
  it reads `appDataStore.getGearList()` (the *closet* via a different path) and
  counts `item.packed`, a field the checklist never sets — so if it were ever
  wired up it would report 0 packed forever.
* `atGearNothingPacked()` (~:4268) is likewise defined and never called.

Left in place deliberately (removal is unrelated cleanup), but they should not
be trusted by anyone reading this area.

#### O4 — CLOSED (2026-09-13) — Packed-name matching was case/emoji-sensitive in three surfaces
`GearPackCore` dedupes items by normalized name (`'Puffy Jacket 🧥'` ≡
`'Puffy Jacket'`) but `GearWeightWidget`, `PackWeightSummaryFull/Widget` and
`GearLogicCore.computePackWeightSummary` look the packed flag up by the **raw**
name. A planned item whose name differs from the closet twin (emoji suffix,
punctuation) therefore reads as *unpacked* on the weight surfaces while the
checklist row shows ticked. Low frequency, easy to reproduce once you have an
emoji in a gear name.

---

## 6. Verified sound

These were checked and are **not** defects:

* `td_gear_checklist` presence-wins semantics: a cleared (`'{}'`) checklist is
  never resurrected by the plan-time `lastApiResult.packedItems` snapshot.
* Fresh-trip ordering: the deployed mount seeds `'{}'` *before* the widgets
  mount, so a brand-new trip renders an unpacked pack.
* Packed-item persistence round-trip: toggle → reload → still packed (after
  G7, including from a legacy array-shaped key).
* `_getPackedState()` vs `_getGearItems()` agreement: the checklist body, the
  AT CTA/caution copy and the Gear Weight card all agree once G1–G6 landed.
* Camp checklist contract: `{ taskKey: bool }`, merged over defaults, own reset,
  `td_locale` is the correct locale key for its labels, EN + ES labels carried
  in-module.
* `td:gear-closet-changed` re-reads are idempotent; duplicate dispatches (e.g.
  Pack All announcing on top of `_writeChecklist`) are harmless.
* Weight overrides and ghost-packed rows survive re-mounts and are excluded from
  the closet-drift baseline exactly once per change.

---

## 7. Verification log

| Check | Result |
|---|---|
| `GearPackWidget.tests.js` | 763 passed, 1 pre-existing failure (`shared css() concatenation` — asserts on `GearItemDetail.mjs`, untouched here) |
| `GearPackCore.tests.js` | 71 passed |
| `PackWeightSummaryFullWidget.tests.js` | 36 passed |
| `ActiveTripView.tests.js` | 1697 passed |
| `TripDesignerView.tests.js` | 1582 passed |
| `GearWeightWidget.tests.js` | 133 passed |
| `PackWeightSummaryWidget.tests.js` | 17 passed |
| `js/camp-checklist.tests.js` | 28 passed |
| `shell.tests.js` | 992 passed, 1 pre-existing failure (`role="presentation"` wrappers) |
| `eslint` (changed files) | clean |
| `audit:console` | 0 blocking, 0 warnings |
| `audit:window-namespace -- --gate` | OK (7 shell writes, all manifest-documented) |

New regression tests added:

* `GearPackWidget.tests.js` — Edit Pack foot + Pack All against the canonical
  list with the plan cache nulled (proven to fail pre-fix: `0/0` and an emptied
  checklist).
* `PackWeightSummaryFullWidget.tests.js` — closet fallback + ghost-packed row.
* `ActiveTripView.tests.js` (Group 24‑G) — stale checklist keys do not inflate
  the stepper count (proven to fail pre-fix: `3 packed · 0 left`), and
  `td_camp_checklist` is in `AT_ACTIVE_TRIP_KEYS` + cleared by teardown.
* `shell.tests.js` (group 21) — the rail gear status resolves the owned closet
  and no longer probes the non-existent ratio helper. **Source-level assertion
  only**: there is no behavioural harness for `RailMounts`, so G5's fallback is
  covered by inspection + this check, not by an executed path.

---

## 8. Change log

| Fix | Files |
|---|---|
| G1, G2, G3 | `src/views/widgets/GearPackWidget.mjs` |
| G4 | `src/views/widgets/PackWeightSummaryFullWidget.mjs` |
| G5 | `src/shell/chrome/RailMounts.mjs` |
| G6, G8 | `src/views/ActiveTripView.mjs` |
| G7 | `src/views/widgets/GearPackCore.mjs` |
| G8 | `src/views/DashboardView.mjs`, `js/views/trip-designer/wiring.mjs` |
| §11 — strategy surface **decided, not implemented** | spec series `docs/pr-gp-1.md` … `docs/pr-gp-5.md`; contract in `docs/gear-optimizer-engine.md` §16. No source change yet, so `audit:public-freshness` and the pack suites are untouched by it. |

---

## 9. Follow-ups closed (2026-09-13)

The four items in §5.2 were worked off together. What changed, and what now
holds them in place:

### O1 — one owner for "a pack change reopens the gear confirmation"

| Writer | Before | After |
|---|---|---|
| `TripDialerWidget` "Pack" (2 actions) | wrote `td_gear_checklist` directly; one of them did not even announce, and **neither** invalidated the confirmation; an absent key was a silent no-op | one `markAllGearPacked()` helper: heals the legacy array shape, persists the canonical `{ name: true }` map, announces `td:gear-closet-changed`, returns whether anything was actually packed (so an empty checklist no longer claims a pack), and the toast fires only on a real pack |
| `HydrationTrackerFullWidget._writeGearChecklist` | persisted + announced, but never invalidated | delegates to `GearPackCore._writeChecklist` (persist + invalidate + AT re-hydrate + announce) |
| `GearPackCore` | invalidation only inside `_writeChecklist` | binds `_invalidateGearConfirmation` to `td:gear-closet-changed`, so a writer that cannot import the module (window-attached widgets) still gets the ONE rule. `_writeChecklist`'s own dispatch lands on the same listener as a harmless no-op |

The dialer still writes the key itself (its window-attached contract forbids
ESM imports — `docs/trip-guide-widget-spec.md` §"Co-located Rule Engine"), but it
no longer owns the *rule*: the announcement is the seam, and GearPackCore is the
only listener that turns it into state.

### O2 — the two "UL target" numbers

`GearLogicCore` now owns both, with the quantity each measures documented in one
place: `UL_TARGET_GRAMS` (5.0 kg, **total** packed weight, used by
`computePackWeightSummary`) and `UL_BASE_TARGET_GRAMS` (4.5 kg, **base pack /
carry-only**, used by the Gear Weight side card's BPW hero). The 4.5 kg literal
and the display strings in the side card are derived from the constant, and the
inspector surfaces now say **"UL total target"** so the two verdicts can no
longer read as the same claim about the same measurement.

This is deliberately **not** a policy change: both numbers stay as they were.
Collapsing to one canonical target is still a product decision — see §9.1.

### O3 — dead divergent counters

`atHydrateGearFocusCard` (a fifth gear counter reading `appDataStore.getGearList()`
and counting an `item.packed` field the checklist never sets) and
`atGearNothingPacked` were removed with the rest of the dead focus-card family
below.

### O4 — packed-name matching

Canonical query added to `GearPackCore`: `_packedKeySet(packedMap)` builds a
`{ normalizedName: true }` index once per render and `_packedKeyHas(set, name)`
is the only way to ask "is this item packed?". `GearWeightWidget` lost its
private `_normGearName` copy (it imports the canonical one) and reads packed
state through the index; `GearLogicCore.computePackWeightSummary` applies the
same key rule, so all three Pack Weight surfaces agree with the checklist row.

**The duplicated counting rule is gone.** `PackWeightSummaryWidget`,
`PackWeightSummaryFullWidget` and `GearWeightFullWidget` each carried an inline
`(function () { … })()` copy of the summary with a raw packed lookup and a
hardcoded 5000 — a third implementation, and the only one the widget harnesses
exercised. All three now call `window.GearLogicCore.computePackWeightSummary`
directly, and the two harnesses that own those cards inject the REAL service
source (as they already did for the taxonomy/GearKit bridges).

### Dead code removed with them

16 functions in `ActiveTripView.mjs` had **zero references anywhere in the
repo** (verified by scan, not by eye) — the five `atHydrate*FocusCard` hydrators,
their four `atWire*FocusCard` wirings, `atWireScoreCard`, `atWireInsightsCard`,
`atHydrateDebriefCard`, `atWireDebriefCard`, `atTripStateBadge`,
`atSaveJournalEntry`, `atReadGearItems`, `atGearNothingPacked`, `atIsGearStep`.
**405 lines** went, and with them the CSS those cards emitted: the AT-15 gear
card (`.ov-gear-ring*`, `.ov-gear-top*`, `.ov-progress-cap`), the AT-16
hydration card (`.ov-hydro-*`), the AT-17 route-map/`.ov-map-stat`/`.ov-loc-*`
family, the AT-only `.ov-tiles` container, and the
`#ov-gear-card`/`#ov-hydration-card`/`#ov-map-card`/`#ov-celestial-card` accent
rules — all verified to contain no token any other source file references.

**What was deliberately NOT deleted:** `.ov-tile`, `.ov-catbar`,
`.ov-finish-btn`/`.ov-catbars` and the whole `.ov-debrief-*` family look equally
"orphaned" from the AT view's point of view, but `CelestialWidget` /
`CelestialFullWidget` render `.ov-tile` and `GearWidget` renders
`.ov-catbar`/`.ov-finish-btn` against this same stylesheet. A naive dead-CSS
sweep breaks live widgets — the deletion above was scoped by per-token
cross-file provenance for exactly this reason.

Still open, and now the only members of that family: `#ov-debrief-card` (its
live reader at `ActiveTripView.mjs` still queries an element no template
renders) and the same shape behind `#at-in-map`.

### Verification

| Check | Result |
|---|---|
| `TripDialerWidget.tests.js` | 493 passed (5 new assertions; the invalidation assertion was proven to fail with the listener muted: `was true, now true`) |
| `GearPackCore.tests.js` | 79 passed (8 new: normalized packing + a shared-corpus agreement check against `GearLogicCore.gearNameKey`, so the two key rules cannot drift) |
| `GearWeightWidget.tests.js` | 145 passed (13 new: emoji-key / emoji-name / not-over-matching, plus the "no raw packed lookup" and target-constant checks; proven to fail with `_packedKeyHas` reverted to a raw lookup) |
| `PackWeightSummaryWidget` / `…FullWidget` | 17 / 40 passed (service source injected; the full-card group pins `UL total target` + "the inline counting-rule copy is gone") |
| `HydrationTrackerFullWidget.tests.js` | 93 passed (real `GearPackCore` source injected in place of the import) |
| `ActiveTripView.tests.js` | 1795 passed (unchanged count — no test referenced any deleted function) |
| `eslint` (all changed files) | exit 0 |
| `audit-html-orphans`, `check-inline-scripts` | clean |
| `check-parse5-fragile` | 1 pre-existing hit (`src/shell/chrome/RailMounts.mjs`) |
| `audit-i18n-dict-parse`, `audit-console` | clean |
| `npx vite build` | clean |
| `npm test` | failing set identical to the pre-change baseline: `shell` 992/1, `panel-content` 3295/8, `DashboardView` 300/5, `GearPackWidget` 763/1, `CrewPanel` 31/1 (proved pre-existing by re-running it with the i18n dict reverted to `HEAD`), `build-theme-css` 32/3 (Windows `file://` loader on the harness's absolute path) |

### 9.1 Still a product decision

The two targets measure different quantities, so one pack can be *under* the
4.5 kg base target and *over* the 5.0 kg total target at once (worn + consumables
weigh more than 0.5 kg). The labels now make that legible instead of
contradictory, but if the product wants a single verdict, pick one quantity
(UL convention is base pack weight) and make the other surface read it — both
constants are already in one place, so that change is a one-liner plus copy.

---

## 10. Addendum (2026-09-18) — the Edit Pack modal foot is one action again

**The `gw-progress-card` in the Edit Pack modal foot is gone** (user request). The foot is now the
single `💾 Update Pack` button in *every* segment — Edit Pack, Dead Weight, Summary — rendered by
one helper, `GearPackWidget._renderEditModalFoot(ov)`.

This **supersedes G1, G2 and G3** in §5 in the most direct way possible: they were bugs *inside* a
copy of the pack-progress card that the modal rendered under its main canvas. The card itself was a
second copy of the confirm gate, which the pack widget's own body already carries canonically
(`gp-confirm-btn` → `globalFinishPacking`) — reachable right behind the modal. With the card gone:

- there is no second "Confirm gear packed (n/N)" readout to disagree with the body (G1);
- there is no modal-local "Pack All" to write an empty checklist from a stale plan cache (G2);
- the modal cannot open on a segment with the "wrong" foot, because there is only one foot (G3).

Removed with it:

| Removed | Why it could go |
|---|---|
| `_computeFootProgressCardArgs()` | only the removed card consumed its `{packedCount, totalCount, ctaIco/Lbl/Cls}` |
| `_wireEditModalFootButtons()` | wired the removed card's Pack All / Unpack All / Summary / Confirm |
| `_refreshEditModalAfterMutation()` | re-rendered the canvas + companion + foot after a foot-button mutation |
| `window._gwBuildProgressCardHtml` (GearWeightWidget) | its only consumer was this foot — the bridge, its baseline entry in `scripts/window-namespace-repo-baseline.json`, and the `gp-em-foot--edit-progress` CSS all went with it |

**What the user loses:** *Pack All* / *Unpack All* were reachable **only** from that card, so packing
the whole list is now a per-row action; *Summary* was a second entry to the same pack-summary modal
(Gear Weight's card keeps its own 🎒 Summary). **What still works:** the confirm gate
(`data-gp-confirm`, pack widget body) and the live write-through of every row toggle, which is why
the foot needs no commit action of its own.

`GearPackWidget.tests.js` pins the new shape (the modal foot is the one Update Pack action, no
progress card / confirm gate / Pack All, unchanged across a segment switch, the body's confirm gate
intact, and the bridge and its wiring gone from the source).

---

## 11. Addendum (2026-09-29) — the pack's strategy becomes an action

### 11.1 Decided

The pack's mode control was a three-segment bar (`📋 Manual` · `✨ Recommended` ·
`🪂 Ultralight`) that reads as an ACTION while the code performs a FILTER. It is
decided that:

- **the state moves to a chip and stays visible.** Row 1 becomes
  `Strategy [Manual] [⋯]`; row 2's duplicate `gp-pc-chip` mode statement goes.
  The mode changes the LIST'S UNIVERSE, so it is a fact about the screen —
  hiding it behind an overflow would leave the user unable to explain their own
  checklist.
- **the choices move behind a card-local `⋯` popover** — the pack's existing
  `.gp-detail-pop` / `popover-open` pattern, never the widget's chrome `⋯`
  (that one is `WidgetRegistry`'s expand / mini / close).
- **the modes become an accessible radiogroup.** Measured defect: the shipped
  control has NO accessible state — `.strategy-segment` is a bare `div` and the
  buttons are plain `<button class="strat-btn active">` with no `role`,
  `aria-checked` or `aria-pressed`. `GearPackWidget._gpEditSegHtml` already
  ships the correct pattern one file away (`role="tablist"` + `aria-selected`).
- **an explicit `Apply to my checklist`**, which is the action the user was
  reaching for. It adds the plan's items **UNPACKED** through the owner
  (`gearPackChecklistMutation('add', { …, unpacked: true })`, the seam
  `_addItemToPack` already reaches with `opts.unpacked`), takes its set from
  `_detectMissingMandatory` + `strategyPlan` rather than a local filter, never
  ticks anything, and is undoable through `_capturePackSnapshot` /
  `GP_SNAPSHOT_KEY`. This EXTENDS §5.2's "a strategy switch writes nothing"
  rule with a user-pressed verb; it does not repeal it.
- **an off-by-default auto-apply**, under its own key `td_gear_pack_auto_apply`,
  triggered by `_tripPlan`'s own input key changing, scoped to ADD membership,
  never ticking, never removing a hand-added row, stated on the chip whenever it
  is on, and inert in `manual`.
- **`manual` as the default** (currently the fallback is `recommended`) is the
  decided direction and its own change, since it alters what a first-run user
  sees. It is a fallback flip in `GearPackCore._gearMode()` plus the widget's
  mount read; no key is renamed.

**Measured, on the BUILT widget with weather on** (so the widest variant
renders; `.freebuff/strategy-row-measure.cjs`): the row carrying the control
needs **543.5px** to stay on one line — strategy group 339.6 + gap 8 +
shortcuts-and-disclosure 171.9 + padding 24 — so it wrapped to 2 lines / 96px on
every card under 544px, and reached 117px at 320px. `chip + ⋯` holds one line
from 360px up (55px). The control was **62%** of that requirement, the mode was
stated twice on the same card, and with no weather two of its three segments
were `disabled` at 0.4 opacity.

**No engine behaviour changes.** `strategyPlan`, the three plans, the tiers and
the missing scan are untouched; this is a surface, an accessibility fix and one
new user-pressed writer.

The work is specified as a five-file PR series — `docs/pr-gp-1.md` (control +
a11y), `pr-gp-2.md` (Apply + Undo), `pr-gp-3.md` (manual default), `pr-gp-4.md`
(auto-apply), `pr-gp-5.md` (the trip-window weather prerequisite) — with the
contract written into `docs/gear-optimizer-engine.md` §16.

### 11.2 Contract drift found (2026-09-29 while writing §11.1)

These are contract drift, not part of the strategy change. This section is the
record of what was FOUND — **§11.3 records what has since been fixed, and what
still is not.** Items below are left in their original wording on purpose: the
finding is the history, the status lives in §11.3.

1. **`td_gear_worn_state` is declared per-trip and coded durable.** This file's
   own storage map said "Cleared on fresh-trip teardown"; there is no
   `removeItem` for the key anywhere in `src/` or `js/`, and
   `AT_ACTIVE_TRIP_KEYS` (documented as removing "EXACTLY this set … so no stale
   trip state can leak into the next trip") omits it — as it omits
   `td_gear_pack_weight_overrides`. A new trip therefore inherits the previous
   trip's worn-vs-carried flags, which feed the BPW / worn-weight math.
   **Owed: a product decision** (is worn state per-trip or per-item?), then
   either the teardown entry or a doc that states the durability on purpose.
   Weight overrides look deliberately durable (the user's own numbers for their
   own gear) and should be pinned as such rather than silently kept.
2. **§5.2 O1 is marked CLOSED while a raw writer remains.**
   `src/views/widgets/TripDialerWidget.mjs` still does
   `setItem('td_gear_checklist', …)` directly (~:795), which skips
   `_invalidateGearConfirmation` and the `td:gear-closet-changed`
   announcement — the exact failure O1 describes.
3. **`gearPackChecklistProgress.clearTripScoped()` clears one key.** Its name
   and both call sites' comments (`js/views/trip-designer/wiring.mjs`,
   `ActiveTripView.mjs`) say per-trip pack state; the body is a single
   `_clearGhostPacked()`. Rename it to what it does, or make it do what it says.
4. **`audit:mockup-parity:gear-pack` SKIPs** because the mockup it names
   (`proposal/gear_pack_concept_v3.html`) is not in this checkout, while
   `proposal/gear-pack-v2.html` and `proposal/gear-pack-strategy-wx-v2.html`
   exist. A gate that can SKIP forever reads as coverage without being any.
5. **The "cannot import" claim on the two legacy copies is stale.** AGENTS.md
   and `BriefingPanel.mjs`'s own comment justify the duplicated
   collapsible-card wiring by saying these files are classic GAS includes whose
   headers forbid `import` / that reaching the shared module "would need a
   `window.*` bridge and a load-order dependency". Both files are inlined in the
   SINGLE `<script type="module">` block that opens at
   `src/views/index-shell.html:1531` (verified: no `</script>` before the include
   at :1632), and `MapPanel.mjs` — inlined in that same block — already has
   three `import` statements. Deleting the copies for
   `import { wireCardToggle } from '/js/card-toggle.mjs'` therefore REDUCES
   GAS-style code; the trade the comment describes is not the one that applies.
6. **The blocking ownership gate is red.**
   `node scripts/audit-gear-storage-ownership.mjs --gate` reports 17 non-owner
   production files, four of them WRITERS (`GearPackWidget`,
   `ActiveTripView`, `TripDialerWidget`, `js/views/trip-designer/wiring.mjs`).
   `wiring.mjs` is a *declared* baselined offender with an exemplary comment —
   that is the model for the other three.

---

## 11.3 Addendum (2026-09-29) — what §11.2's drift looks like after the fixes

Worked the same day the drift was found. Status per §11.2 item, with the
verification that backs each one.

| § | status | what changed / what is left |
|---|---|---|
| 1 — worn state | **FIXED** | Worn state is **per-trip** (product decision, 2026-09-29). `GearPackCore._clearTripScopedPackState()` clears the ghost map AND the worn split; the `gearPackChecklistProgress.clearTripScoped()` bridge now calls it; and `AT_ACTIVE_TRIP_KEYS` names `td_gear_worn_state` so the Active Trip's teardown drops it too. `td_gear_pack_weight_overrides` is **deliberately durable** (the user's own numbers for their own gear) and `td_gear_pack_strategy` is the device's mode — both are now stated as such at the seam that skips them. |
| 2 — raw writer in Trip Dialer | **FIXED** | `markAllGearPacked` no longer persists the key. It calls `gearPackChecklistProgress.setPacked(name)`, a new write half of the existing allowlisted bridge, backed by the Core `set` primitive — which sets the packed flag **without flipping it** (a bulk action that toggled would unpack the rows it was applied to twice), keeps the used-state and ghost map in step, and announces `td:gear-closet-changed` itself. `TripDialerWidget.tests.js`: **654 passed, 0 failed** (was 650/4 while the harness had no bridge). |
| 3 — `clearTripScoped` over-promise | **FIXED** | It now does what its name says: ghost map + worn split, both owner-side. |
| 4 — SKIPping mockup gate | **OPEN** | `audit:mockup-parity:gear-pack` still names `proposal/gear_pack_concept_v3.html`, which is not in the checkout, while `proposal/gear-pack-v2.html` exists. Repointing needs the entry's `renames` map re-derived against v2 — that is a real piece of work, not a path edit, so it is left recorded rather than half-done. |
| 5 — "cannot import" claim | **PARTLY FIXED** | `BriefingPanel.mjs`'s copy is **deleted**: `_wireBrCardToggle` had **no call site anywhere in the repo** (verified repo-wide), so the duplication was dead code, not a trade. Its comment now records the deletion and why the excuse was false. `BriefingPanel.tests.js`: **107 passed, 0 failed**. Still to correct in the same spirit: the matching claim in `js/card-toggle.mjs`'s header and the sentence in AGENTS.md; `TripDialerCompanionCard.mjs`'s own copy of the pattern is untouched. |
| 6 — ownership gate red | **PARTIALLY FIXED** | The four WRITERS were the target. `GearPackWidget` (mode key → new `GearPackCore._setGearMode`) and `TripDialerWidget` (checklist → the bridge) are **done**, so the gate now reports **16 non-owner files and TWO writers** instead of 17 and four. `js/views/trip-designer/wiring.mjs` and `ActiveTripView.mjs` were attempted and **reverted**: both suites' sandboxes publish no `gearPackChecklistProgress` bridge, so the owner-side call silently did nothing and their assertions failed (`TripDesignerView.tests.js` 2701/1 → 2700/2; `ActiveTripView.tests.js` "deployed mount seeds an empty live checklist"). Migrating them needs those two sandboxes taught to publish the bridge first — `TripDialerWidget.tests.js` `buildSandbox` now shows the pattern — and the reason is recorded in-file at both call sites so it is not re-attempted blind. |

**Also still open from the same review:** `js/views/trip-designer/wiring.mjs` and `src/views/ActiveTripView.mjs` remain declared baseline writers, and the ownership gate stays red on them by design until the sandbox work above lands.

[read_files: showing lines 442-500 of 500.]

---

## 12. Addendum (2026-09-29) — §11.1's series, part 1 and 2 landed

`pr-gp-1` and `pr-gp-2` are implemented. `pr-gp-3`–`pr-gp-5` are **not**, and the reason is
recorded in §12.2 rather than left implicit.

### 12.1 What landed

| PR | What | Verification |
|---|---|---|
| **GP-1** | The three-segment bar is gone — in markup and CSS. Row 1 is `Strategy [chip] [⋯]`: the chip always names the mode, and the `⋯` opens a **card-local** popover whose three modes are a real `role="radiogroup"` / `role="radio"` + `aria-checked` set with a one-line hint each, a roving tabindex, arrow-key movement that SKIPS a disabled choice, ESC-to-close with focus restored, and mutual exclusion with the row detail popovers. Row 2 dropped its duplicate mode chip and keeps the `No forecast` warning. The no-weather case now **states** the reason (`aria-disabled` + a visible "Needs a forecast") instead of two segments at `0.4` opacity whose only explanation was a `title` hover. | `GearPackWidget.tests.js` **1556/0**. A new group pins the chip, the radiogroup, the roving tabindex, the trigger's `aria-haspopup`/`aria-expanded`/`aria-label`, the popover shipping `hidden`, that the mode is stated exactly ONCE per card, and that the warning survives the swap. The ten assertions that pinned the retired segments were rewritten to the new contract rather than deleted. **Mutation-proved**: removing `role="radio"` and re-adding the row-2 chip fails 5. |
| **GP-2** | `Apply to my checklist` in the popover, and `Undo last apply`. Apply takes its set from the engine's own `strategyMissing` (the `_detectMissingMandatory` output the rows are rendered from — a second list is what `audit:gear-parity` exists to catch), writes every row through `gearPackChecklistMutation('add', { …, unpacked: true })`, and re-mounts once. It **never ticks**: the tick stays the user's, which is §16.3's rule extended by a user-pressed verb rather than repealed. `manual` offers the row `aria-disabled` with the reason in words, never a dead `0`. | The Undo path is the spec's option **(a)**: the pre-apply checklist map rides the **existing** `GP_SNAPSHOT_KEY` and is **carried forward** by `_capturePackSnapshot`, so Undo stays valid across the re-mounts Apply itself causes. Both `true` AND `false` entries are recorded, because Apply adds `false` rows and restoring only the ticked ones would drop what the user added on purpose. One-shot: a second Undo cannot replay a stale map. `GearPackCore.tests.js` 350/0. **Mutation-proved**: `unpacked: true → false` fails the tick assertion with all 14 rows reported as ticked, and a no-op restore fails the byte-for-byte restore. One assertion had to be REWRITTEN rather than trusted: it compared a normalized key set against the raw map, so it passed under the tick mutant until it was re-asked through `_packedKeySet`. |

i18n: 20 new flat keys across the two PRs, EN + ES (`audit-i18n-dict-parse` clean, and the
`public/` mirror re-synced — the parity half of that gate fails the moment a key is added to
`js/i18n-dict.mjs` without `node scripts/sync-esm-mirrors.mjs`).

### 12.2 What is NOT landed, and why

- **GP-3 (`manual` default) — specified, unblocked, deliberately deferred.** The flip is two
  lines (the two fallbacks, located by `_gearMode` and the mount read, never by line number).
  Attempting it turns **11 assertions across 5 fixture groups** red — not product bugs: those
  fixtures seed no mode and assert *recommended-mode* rendering (the `NOT IN CLOSET` tier chip,
  `Pack All` over visible rows, the nothing-packed confirm warning, the unconfirmed Focus-grid
  rule, the AT confirm bar). Per §12.1's own rule — a fixture that seeds `'recommended'` is
  asserting a CHOICE, not the default — the correct follow-up is to seed that key in those five
  groups and add the new cases, **not** to weaken them. Shipping the flip with a red suite is
  worse than shipping it second, so it is queued whole.
- **GP-4 (auto-apply) — blocked on GP-5 by its own spec** ("the trigger is only honest if the
  plan's weather is the trip's window"). The seam it needs is real and ready: the snapshot now
  carries a restorable pre-apply map, and `Apply` is the one writer to automate.
- **GP-5 (the weather window) — BLOCKED, and it is a probe, not a fix.** The spec is explicit that
  it "deliberately does not assert a root cause": it requires a **browser probe against the built
  app** (a trip starting tomorrow, capturing `_wxCandidates`, the service `days[]` shape and date
  FORMAT, `_scanTripTemps`, `_getWeather`, and the env-preview payload) to pick between cause A
  (date matching), B (horizon) and C (a now-only preview seam). No such probe has been run and
  the harness to run one is not available here, so choosing a cause would be a guess. The
  report is real and unexplained: `Dawn Low (17°C)` and `Day Peak (17°C)` — identical low and
  high, which is the signature of a context filled from a single current reading, because one
  reading cannot have a low different from its high.
- **§11.2 #4 (the SKIPping mockup gate) is still OPEN** and is a real coverage lie: it names
  `proposal/gear_pack_concept_v3.html`, which is not in the checkout, so `audit:mockup-parity`
  SKIPs forever while other gear mockups exist. Repointing needs the entry's `renames` map
  re-derived against v2.
- **§11.2 #5 remains partly open** — `js/card-toggle.mjs`'s header and the AGENTS.md sentence
  still carry the "cannot import" claim; `TripDialerCompanionCard.mjs` still has its own copy.

---

## 13. Addendum (2026-09-29) — reconciled against the surface inventory

`docs/gear-surface-inventory.md` was written the same day to answer the question
this audit deliberately left out: **which of the four jobs — plan/pack, gate,
audit, report — is each surface for.** The two documents describe one domain, so
their split is now explicit rather than assumed:

| Question | Owner |
|---|---|
| Where does a surface render, and can it change state? | this document, §2 |
| What is each key's storage contract? | this document, §3 |
| Which list is canonical to count? | this document, §3.1 |
| What contract drifted, and what was fixed when? | this document, §5, §9, §11, §12 |
| **Which job a surface serves, and what it owes** | the inventory, its §2, §3 and §6 |

Where the two disagree about a **stored fact**, §3 here wins. Where they disagree
about a surface's **purpose**, the inventory wins. A change that makes one of them
wrong makes both wrong until both are updated.

### 13.1 What this reconciliation changed here

- **§2 gained a Job column** carrying the inventory's S-number for each surface,
  so the same surface is named once and pointed at twice instead of described
  twice.
- **Four surfaces this table did not list were added**, because the inventory
  named them: the **Pack Summary modal** (S5 — the only surface that can leave
  the device, and it was absent from this table entirely), the **Hydration &
  Nutrition card** (S3, mounted in the same gear side panel as the weight and
  category cards), the **AT wrap-up "Gear & Audit" card** (S6 — the only canvas
  surface that names the audit job) and the **Trip Dialer companion** (S7, whose
  Gear cell and Gear radar dot state different facts).
- **The pack card's summary row was split into two.** One row claimed "AT
  focus/secondary grid once packed is confirmed" for both, but they are two
  different renderings: **v2** exists only on `#slot-gearpack-at`
  (`_gpSummaryV2`), while the dashboard `#slot-gearpack` and the two secondary
  grids are always the **v1** summary. Reading them as one surface is what let
  the inventory's F1 — a live-trip card stating a pre-departure fact — go
  unnoticed.
- **§3 did not change.** The storage map is this document's alone, and the
  inventory defers to it by name.
- **The inventory's §6 is a *target*, §2 here is *current state*.** Where they
  differ — the full panel is editable today, and the inventory's target says it
  should become the read surface — that difference is the work, not a conflict.
  §2 records what ships; the inventory's §6 records what each surface owes.

### 13.2 The one finding that is also a correctness bug

The inventory's **F6** — `atGearToolStatus()` taking its total from
`atGearPackCounts()` (the closet) and `_readGearPackRailStatus()` filtering its
own key set — is a breach of §3.1 by two readers. That is why the inventory files
it as an ownership finding and **this document files it as a defect**: it is the
reported `20/68 packed`, where one label carries the closet's count beside a
missing-item half that is checklist-aware, so the chip states two universes at
once.

Its fix belongs in §5.2 (or §5.1, when it lands) and its guard is a gate in the
shape of `audit:gear-storage-ownership`: no production module may produce a
packed/total pair outside `gearPackChecklistProgress()`.

### 13.3 The rest of the inventory's findings are not defects

The inventory's F1–F5 and F7 are statements about **purpose** — a live-trip card
stating a pre-departure fact, an audit job with no canvas surface, one weight
split rendered four times, two components called a companion, a pass-through
panel, three summary designs. None is a wrong value, a lost write or a storage
breach, so they are deliberately **not** filed in §5. Filing them here would make
this document's defect list mean two different things, which is the failure mode
§11.2 was written to prevent.

---

## 14. Addendum (2026-09-29) — who may write the closet

The pack's relationship to the closet is now decided rather than implied. This
addendum records the **storage** consequences; the job-level contract (the four
rules) lives in `docs/gear-surface-inventory.md` §11, and the work is
`docs/pr-gp-6.md` … `docs/pr-gp-9.md`.

### 14.1 The rule

**No surface outside the closet layer writes `td_gear_closet`.** The pack's
create path is a **dialog hand-off**: it launches the closet's own editor with a
pre-filled item and lets that editor own the write, its validation and its
invalidations. What the pack may do to the closet is *ask*.

This is the same boundary `audit:gear-storage-ownership` already enforces for the
pack's own keys, applied to the one key the pack is deliberately not the owner
of (§3).

### 14.2 What that means per key

| Key | Consequence |
|---|---|
| `td_gear_closet` | Written only by the closet layer, through its own dialog. The pack reads it (`_getAllClosetItems`, `_getOwnedClosetItems`, `_getGearItems`) and never writes it. |
| `td_gear_packed_missing` | The **only** key a create-from-pack touches beyond the checklist: the ghost entry for the created name is deleted at save, so the placeholder is adopted rather than duplicated (inventory §11.4). |
| `td_gear_pack_weight_overrides` | Stays **pack-scope, deliberately**. A weight edited in the pack is *this pack's* number for the item; promoting it into the closet would give one item two weights, which is the drift class §5.2 documents. Written by `GearPackCore._setWeightOverrides`, never a closet path. |
| `td_gear_used_state` / `td_gear_worn_state` | Carried onto the created row; the ghost's flags must survive the hand-off (inventory §11.4 items 3–4). |
| `td_gear_checklist` | Touched only through `_writeChecklist`, which is what reopens the confirmation (§3) — and is why the create affordance is gated on that confirmation rather than on the trip's phase. |

### 14.3 The hazard this rule protects against

The pack keys its rows by **normalized name**, and `td_gear_closet` is keyed by
whatever the closet's editor stored. A create-from-pack that appends a second row
whose name normalizes to an existing one creates exactly the split §3.1 and the
gear-storage-ownership note describe: a row the user ticked can read as unpacked
because the stored key differs from the name being looked up.

The path has no guard today: `_forceCreate: true` makes the dialog call
**`addGearItemServer`** (an append) even when a name is pre-filled
(`GearEditDialog.html:1966`, `:2380`), the server's add path has no uniqueness
check, and the app's only duplicate detector (`globalDetectGearDuplicates`) is
bound to CSV import. `pr-gp-7.md` adds the client-side warning at the one place
the pack can raise it — its own launch — without touching the shared dialog.

### 14.4 Coverage today

| Row | Offers the hand-off? |
|---|---|
| Unowned recommendation row | yes (`GearPackRender.mjs:1108`) |
| Ghost row (popover action row) | yes (`GearPackRender.mjs:1268`), and the save clears the ghost |
| Swap drawer's create | yes (`globalShowAddGearModalWithPrefilledCategory`) |
| The backpack advisory's ghost list (`_gpGhostSummaryHtml`) | **no** — name/category/weight and Close only |
| Quick-add rows | a different action (`data-gp-qa-add`, `+ Add to Pack`) — adding to the *pack*, not the closet |

---

## 15. Addendum (2026-09-29) — §14's hand-off series, PR-GP-6 … PR-GP-9

All four landed. The rule is §14.1 (**no surface outside the closet layer writes `td_gear_closet`**);
these four make the pack's end of that hand-off uniform, guarded, and provable.

| PR | What | Verification |
|---|---|---|
| **GP-6** | The closet hand-off **addresses itself**. `data-gp-add-closet-name/-cat/-wt` carries the item, and the handler PREFERS those attributes before the existing ancestry resolution — so a button in the teleported ghost list (which has no `.gp-item-missing` ancestor by construction) opens the pre-filled create dialog instead of the closet panel. Every existing site is untouched, because the fallback is unchanged. `_gpGhostSummaryHtml` gains the per-row action, so the backpack advisory's ghost list stops being a dead end (it detected the ghosts, stated the fact, opened a list, and offered Close). `+ Add to Closet` is keyed (`widget.gearpack.addToCloset` + a per-item `addToClosetAria`) at all three sites — it was hardcoded English in two of them. | A test renders the list through the REAL renderer and pins both rows, the address attributes, and the per-item accessible name; a second case pins the quick-add box icon as NOT addressed, which is the spec's named regression risk (that icon is the attribute's OTHER meaning — open the closet PANEL). |
| **GP-7** | Creating from the pack now **asks when you already own the name**. The name is resolved through the pack's own canonical read (`_normGearName` over the owned closet) — the same resolution the row used to call the item unowned — and a match raises the shared confirmation with both honest choices: **Pack the one I own** (a PACK action; the item exists, so nothing is written to the closet) and **Create it anyway** (re-enters the unchanged launch). No match → the ordinary launch, unprompted. The prompt lives in the PACK, not the shared dialog: the dialog is the closet layer's surface, and teaching it the pack's normalization would put pack knowledge in the closet. | The matched branch is asserted **not** to reach the dialog bridge — the append is the whole hazard §14.3 describes. Also: exactly one prompt per action, both copy branches, and no prompt for a free name. **Mutation-proved**: skipping the warning fails 4 assertions. |
| **GP-8** | The create affordance is gated on `_readConfirmState().packedComplete !== true` — **one predicate, one place**, threaded to both row sites and the ghost list. The reason is storage, not taste: every pack mutation funnels through `_writeChecklist`, which calls `_invalidateGearConfirmation()` and drops `packedComplete`, so creating on a confirmed pack silently reopened the trip's confirmed pack. "Pre-deploy only" and "unconfirmed only" are the same instruction in the normal flow and disagree only for an active-but-unconfirmed trip — which is exactly the case where re-packing is legitimate, so the gate is the confirmation and NOT a second phase test. | Confirmed → no create action in the row markup; unconfirmed → it is there; the ghost list withholds the action but **still reports** the item (the honest fallback). `Pack`, `Swap`, the worn toggle, the weight picker and `Edit` on owned rows are untouched — the audit job needs them. |
| **GP-9** | The adoption contract is asserted, and the boundary is checkable. The five facts of inventory §11.4 run through the real seams: seed a ghost, tick it, set used + worn, invoke the dialog's save callback, then assert the ghost entry is **gone** (adopted, not duplicated), the tick survived, both flags carried, and the confirmation reopened. Plus a source-level boundary invariant in the repo's existing style: no `GearPack*.mjs` module **writes** `td_gear_closet` (reads are free), and the create path references one of the three sanctioned closet-editor bridges. | The boundary check carries an **anti-no-op floor**: it FAILS when it finds zero bridge references, because a sweep that silently stops matching must not read as a clean tree — the rule `audit:coordinate-pair-ownership` and `audit:widget-tints` already carry. **Mutation-proved**: renaming all three bridges fails it (and 20 other assertions); the tick/flag/confirmation facts are each read from storage, not from a comment. |

Two implementation notes worth keeping, because both were found by the new tests rather than by
reading the spec:

- **The pack's `t` is the two-argument `_tGp`.** Passing `{ name }` as a third argument printed the
  placeholder LITERALLY in the new `aria-label` ("Add {name} to your gear closet"). The interpolation
  now happens at the render site. A 3-arg resolver is the natural assumption and it is wrong here.
- **`data-gp-action="open-gear-closet"` is two meanings on one attribute.** The quick-add panel's box
  icon legitimately keeps it (open the PANEL), so "the confirmed pack offers no create action" cannot
  be asserted by the attribute's absence — it has to be scoped to the create button. A global
  assertion would have read the box icon as a leak and passed for the wrong reason.

`charcountMax` on the i18n audit was raised 750K → 755K with the reason recorded in-file: 12 new keys
(EN+ES), the `dupe.*` set being the reason the prompt can be honest in both locales. `public/`'s mirror
re-synced.

**Still open from the earlier sections** (unchanged, for the same reasons): GP-3 (`manual` default),
GP-4/GP-5 (auto-apply and the weather-window probe), §11.2 #4 (the mockup-parity gate that SKIPs
forever), and §11.2 #6 (the two remaining declared baseline writers).
