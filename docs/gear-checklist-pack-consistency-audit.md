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

---

## 2. Surfaces in this audit

| Surface | File | Where it renders | Mode |
|---|---|---|---|
| Gear Pack card (interactive checklist) | `src/views/widgets/GearPackWidget.mjs` | AT focus grid `#slot-gearpack-at` (gear step), Dashboard `#slot-gearpack` | editable |
| Gear Pack summary card | same widget, `_mountGearPackSummary` | AT focus/secondary grid once packed is confirmed | read-only |
| Gear Pack full panel | `src/views/widgets/GearPackFullWidget.mjs` | AT inspector (rail tab) | editable |
| Gear Pack **Edit Pack** modal | `GearPackWidget._openEditPackModal` | body-level overlay from the rail tab / stepper chip / ✏️ Edit Pack | editable |
| Gear Pack logic + data access | `src/views/widgets/GearPackCore.mjs` | imported by the widget (+ Gear Weight) | — |
| Gear Pack HTML builders | `src/views/widgets/GearPackRender.mjs` | imported by the widget | — |
| Gear Weight card (progress + Pack All/Confirm) | `src/views/widgets/GearWeightWidget.mjs` | AT side panel `#at-side-weight-content` | editable |
| Category Distribution card | `src/views/widgets/GearCategoryWidget.mjs` | AT side panel `#at-side-category-content` | read-only |
| **Pack Weight** inspector panel | `src/views/widgets/PackWeightSummaryFullWidget.mjs` | AT inspector `#at-insp-pack-weight` | read-only |
| Pack Weight dashboard card | `src/views/widgets/PackWeightSummaryWidget.mjs` | Dashboard | read-only |
| End-of-day camp setup checklist | `js/camp-checklist.mjs` | appended inside the Gear Pack card (overnight only) | editable |
| Rail gear tab status | `src/shell/chrome/RailMounts.mjs` (`_readGearPackRailStatus`) | left rail `data-pack-status-for="gear-checklist"` | read-only |
| AT gear CTA + caution copy | `src/views/ActiveTripView.mjs` (`atGearPackCounts`, `atGearPackedRatio`, `atGearPackCautionText`) | AT deploy row / stepper chip | read-only |

---

## 3. Storage map

| Key | Owner | Shape | Writers | Notes |
|---|---|---|---|---|
| `td_gear_checklist` | Gear pack (packed state) | `{ [itemName]: true \| false }` | `GearPackCore._writeChecklist` (canonical seam), AT deployed-mount seeds `'{}'` for a fresh session | **The** packed-state key. Key *presence* wins, even `'{}'` (so Clear packed can't be resurrected by the plan snapshot). Legacy array-of-names shape is still healed on read. |
| `td_gear_packed_missing` | Gear pack | `{ [name]: { cat, wt } }` | `GearPackCore._setGhostPacked` | "Ghost packed" — packed straight from a recommendation without a closet entry. |
| `td_gear_pack_weight_overrides` | Gear pack | `{ [name]: grams }` | `GearPackCore._setWeightOverrides` | Inline weight edits for this pack only. |
| `td_gear_worn_state` | Gear pack | `{ [name]: true }` | `GearPackWidget` | Worn-vs-carried split (drives BPW/worn weight). Cleared on fresh-trip teardown. |
| `td_gear_used_state` | Gear pack / dead-weight audit | `{ [name]: bool }` | `GearPackWidget` | Post-trip "did I actually use it" audit; read by Summary/AT Full. |
| `td_gear_pack_strategy` | Gear pack | string (`manual` / `recommended` / `ultralight`) | `GearPackWidget` | Drives which rows render as recommendations. |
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
