# Widget & Panel Session Isolation — Cross-Surface State Audit

**Status:** Audit + fixes — 2026-09-18. Describes what ships today; where this document and the code disagree, the code wins.

**Scope:** the surfaces that preview a *session* rather than draw a map — the Trip History card ("recent trips"), the Gear Pack family, and the Journal family. The map surfaces were audited separately in `docs/map-preview-consistency-audit-2026-09.md`, which established the same rule for previews (`a preview is cleaned before it is shown`: no previous route, layer or marker may survive into the next open).

**Related:** `docs/map-preview-consistency-audit-2026-09.md`, `docs/journal-surface-consistency-audit.md`, `docs/widget-mini-state-contract.md`, `docs/god-file-decomposition-plan.md`, and `docs/AUDIT_SEPT_2026.md` §24 (the checklist & gear pack consistency audit, which absorbed the former standalone checklist audit on 2026-09-29).

> **The one-sentence summary:** the map bug was one instance of a general shape — a *page-level singleton* (module state, or one DOM node) holding a *per-session* fact — and the same shape existed in three non-map surfaces: the gear pack's last-mounted surface impersonating "the" pack, the trip-history card reading its own previous render, and the journal letting a browse of an **archived** trip write into the **live** one. All nine reachable instances (S1–S9) are fixed; one structural gap and one deliberate preference remain, both listed below.

---

## 1. The failure mode: what "session isolation" means here

A surface is *isolated* when its render depends only on (a) the props it was mounted with, (b) storage read at mount time, and (c) DOM it owns. Three leak classes break that:

| Class | Shape | How it shows up |
|---|---|---|
| **L1 — render scope** | a module-level `var` holding a **per-mount** fact (`props`, `slot`, an open dialog, a "current" list) | the **last** surface to mount becomes "the" surface: an action on one card re-renders it with another card's props; an announcement refreshes only one of two live cards |
| **L2 — cross-session data** | module state that outlives a trip change (the `td_*` keys *are* cleared at teardown; module state is not) | a **new** trip's preview is fed the **previous** trip's plan |
| **L3 — render order** | a mount that queries the DOM *before* it has written it | the **previous** render's nodes are read and then discarded, so the new card shows the fresh template's placeholders forever |

L2 also has a DOM form: a preview that reads a store whose owner is another surface's *open* session (an archived trip, a closed trip's journal) and renders it as if it were its own.

## 2. Surfaces audited

| Surface | File(s) | Slots it can occupy at once |
|---|---|---|
| Recent trips (card) | `src/views/widgets/TripHistoryWidget.mjs` | 1 (dashboard grid) |
| Recent trips (panel + card) | `src/views/widgets/TripHistoryFullWidget.mjs`, `src/panels/HistoryPanel.mjs`, `src/panels/_shared-panel.mjs` | 1 |
| Gear pack (card) | `src/views/widgets/GearPackWidget.mjs` | **3** — AT canvas card (`#slot-gearpack-at`), AT tool panel (`#at-insp-gear-pack-body`, via `GearPackFullWidget`), and the Edit Pack modal's own canvas |
| Journal (card) | `src/views/widgets/JournalWidget.mjs` | 2 (dashboard-less: the AT canvas card + the Edit Journal modal's canvas) |
| Journal (panel) | `src/views/widgets/JournalFullWidget.mjs` | 2 (`at-canvas-inspector-journal`, the inspector's `journal` panel) |
| Reference: hydration card | `src/views/widgets/HydrationTrackerWidget.mjs` | 1 per view (dashboard, AT canvas) — the pattern the gear pack was modelled on |
| Reference: map previews | `js/components/map-leaflet/preview.mjs` | private per host (done previously) |

**Why the gear pack is the hard case:** it is the only preview in the app that can be mounted three times in one session, so every module singleton inside it is a latent cross-surface channel.

## 3. Findings

**Fixed** = guarded *and* pinned by a test that fails without the fix (mutation-checked against the pre-change module).

| # | Surface | Class | Where a closed session leaked into a preview | Status |
|---|---|---|---|---|
| S1 | Gear pack | L1 | `_lastMountProps`, `_currentMissing`, `_activeCategoryFilter`, `_derivedHydrationNames` were module singletons: the last mount's props/missing-list/filter/tab were used for **every** surface, so a pack action on one card re-rendered it with another's shape (and a second card inherited the first's category tab) | **fixed** — per-slot mount records (`_gpMounts`); the tab survives a re-mount of the *same* slot only |
| S2 | Gear pack | L2 | `_gpHydLastResult` remembered the planner's announced plan with **no trip scope**: module state survives a trip change (unlike the `td_*` keys), so a brand-new trip's checklist showed the previous trip's water/food rows | **fixed** — the announcement is remembered with its scenario signature (`_gpHydResultSig`); a different trip falls back to the live draft |
| S3 | Gear pack | L1 | the weight picker's confirm re-rendered the edited surface with `_lastMountProps` — i.e. with the **other** surface's props (the AT card's confirm gate appearing on the dashboard-style card) | **fixed** — `_openWeightPicker(slot, props, …)` closes over its own mount's props |
| S4 | Gear pack | L1/L3 | the Edit Pack modal and the three teleported dialogs (swap / summary / drift) were torn down by **any** slot's `unmountGearPackWidget`, and the modal's close re-mounts its **source** slot: an unrelated surface unmounting could delete another surface's open dialog and re-mount a slot being torn down | **fixed** — the page-level `GearPackEditModal` controller records `session.slot`, rejects close/teardown from another slot, and uses `remount:false` when that source is being unmounted; `_gpOverlayOwnedBy(home, slot)` still decides the three card-owned dialogs |
| S5 | Gear pack | L3 | a re-render while a dialog was **open** minted a fresh hidden copy of its markup in the card; the finders then tracked the *duplicate*, so the close path hid the invisible copy and left the **visible** dialog stuck on `<body>` with a dead ✕ | **fixed** — `_overlayStillOpen()` prefers the open (teleported) node |
| S6 | Recent trips | L3 | `mountTripHistoryWidget` painted the mini-preview figures (`N trips`, `X km total`) through queries issued **before** `slotEl.innerHTML = html`: it read the previous mount's nodes and then replaced them, so the collapsed card showed the template's literal `0` / empty km on every mount | **fixed** — the values are applied after the render, from the new markup |
| S7 | Journal | L2 | the historical (Trip Details) day pills did `state.activeDay = target; _saveState(state)` where `state` is the **live** journal — browsing an archived trip's days stamped that day onto the current trip's journal, which then opened on it | **fixed** — an archived day switch is view-only |
| S8 | Journal | L2 | the compact summary ignored `props.trip` entirely: it rendered the **live** journal's name, notes, moments and day keys for an archived trip, while the full companion already merged `trip.days` over it. Two renderers for one input, disagreeing (and offering an Edit affordance that writes to the live journal) | **fixed** — the compact summary takes the trip's day keys + day entry (trip wins) and drops the Edit affordance, matching the companion |
| S9 | Journal | L1/L3 | the Edit Journal modal was closed by `unmountJournalFull(anySlot)` although its close re-mounts its **source** slot — the AT journal panel owns the modal while the inspector's `journal` panel is a different slot | **fixed** — `_jeModalOwner` |
| S10 | Hydration card | L1 | `_htHydSlot`/`_htHydProps` are a single live-sync target, so with two mounted cards an announcement refreshes only the last one. Unmount *is* guarded (`_htHydSlot === slotEl`), and today the card has exactly one slot per view, so there is no reachable leak | **open (structural)** — fan out per mount like the gear pack when a second hydration slot lands |
| S11 | Journal | — | `_jfHistTab` (archived Trip Details tab) is module-level: a second archived trip opens on the tab the previous one was left on. It is a UI preference (like the pack's category tab), not trip data, and it is re-validated against the trip's available tabs | **open (deliberate)** — recorded here so it is a decision, not an oversight |

## 4. Verified clean (so the next reader does not re-audit it)

- **Recent trips** — `TripHistoryWidget`, `TripHistoryFullWidget`, `HistoryPanel`, `_shared-panel`: no module-scope mutable state at all (the module-level bindings are frozen templates, sort keys and label maps). Every mount resolves its trips from `props.items` or reads `trip_dialed_pastLogs_cache` **fresh**; the trip-detail opener passes the clicked trip through props.
- **Gear pack data layer** — `GearPackCore.mjs` / `GearPackRender.mjs`: no module-level cache; every read (`_getPackedState`, `_getWeightOverrides`, `_getWeather`, `_getAllClosetItems`) goes to storage / the live globals at call time.
- **Journal storage layer** — `JournalService.readJournalState()` re-reads and migrates on every call (and only hydrates the trip draft into a **pristine** journal, without persisting). The live journal's key is cleared by the trip teardown (`DashboardView` reset list, AT finish), so cross-trip leakage through storage is handled at the source.
- **Journal widgets** — no module-level mutable data: `state`/`dayData` are per mount, `_cachedInspectorSlot` is function-local and re-resolved when `!isConnected`.
- **Gear pack quick-add search** (`_gpQuery`, chips, sort, `_gpPicked`) — module-level, but reset on every open, and the overlay itself is a per-card element. Verified not to leak across surfaces.

## 5. The contract

1. **A per-mount fact belongs to the mount.** Store it on a record keyed by the slot (`_gpMounts`), never in a module `var` — and drop the record on unmount so a torn-down surface is never a target again.
2. **A page-level singleton needs an explicit owner.** One modal / one live picker per page is fine; the *source* slot decides who may close it, teardown included (`GearPackEditModal.session.slot`, `_jeModalOwner`, `_weightPickerSlot`, `_mobileBarOwner`).
3. **A cache that crosses a session needs a signature.** Anything remembered across mounts that is really "for a trip" (the hydration announcement) must be invalidated when that trip's inputs change.
4. **A preview reads storage fresh, at mount.** Never reuse the previous render's DOM, and never read a value before the markup that owns it has been written.
5. **A preview never renders another surface's session.** If the caller hands you a trip (or any owner object), that object is the source of truth — the live store is a fallback for "no owner", not a merge base.
6. **A teardown may only destroy what it owns** — nodes, listeners, dialogs, refs.

## 6. Regression coverage

| Fix | Test |
|---|---|
| S1–S3 | `GearPackWidget.tests.js` — *live mounts: every mounted pack follows the plan…*, *announced plan is scoped to the trip it was computed for*, *weight picker: confirm re-renders the surface it was opened on* |
| S4 | `GearPackWidget.tests.js` — *Edit Pack modal belongs to the surface that opened it*, *teleported dialog survives another surface's unmount* |
| S5 | `GearPackWidget.tests.js` — *open dialog survives a re-render (no duplicate steals the close path)* |
| S6 | `TripHistoryWidget.tests.js` — mini-preview group (a slot whose `[data-bind]` nodes only exist after the new markup lands) |
| S7, S9 | `JournalFullWidget.tests.js` — *archived trip: day switching never writes the live journal*, *Edit Journal modal: only its opening surface may close it* |
| S8 | `JournalWidget.tests.js` — *summary card: an archived trip never inherits the live journal* |

Each group was mutation-checked: reverting the guard fails the group (and for the gear pack, the whole pre-change module was run against the new tests — 9 of them fail there).

**Verify with:** `node src/views/widgets/GearPackWidget.tests.js`,
`node src/views/widgets/TripHistoryWidget.tests.js`,
`node src/views/widgets/JournalWidget.tests.js`,
`node src/views/widgets/JournalFullWidget.tests.js`,
`node src/views/widgets/HydrationTrackerWidget.tests.js`.
