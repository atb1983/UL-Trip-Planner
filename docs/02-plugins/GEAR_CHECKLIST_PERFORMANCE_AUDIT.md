# Gear Checklist — Performance Audit and PR Plan

**Status:** Audit / proposal (no implementation in this document)
**Date:** 2026-12-17
**Reported symptom:** Packing, using autofill, unpacking, and deleting rows feel slow. Users report a 2–3 second wait before the checklist shows the new state.
**Scope:** The gear checklist action path: row toggles, Pack all / Unpack all, category pack, autofill apply, delete/remove, and the re-renders and storage writes they cause.

**Files reviewed:**

| File | Role |
|---|---|
| `src/views/widgets/GearPackWidget.mjs` (16.5k lines) | Mount, render orchestration, click handlers, autofill sheet, side-card refresh |
| `src/views/widgets/GearPackCore.mjs` (13.8k lines) | Checklist store, mutation seam, engine projections, storage helpers, pack list channel |
| `src/views/widgets/GearPackRender.mjs` (4.5k lines) | Pure HTML builders for rows, summary, and overlays |
| `src/views/widgets/GearPackEditModal.mjs` (3.1k lines) | Edit Pack footer and companion refresh |
| `src/views/widgets/GearWeightWidget.mjs` | Weight side card, re-mounted after pack actions |
| `js/trip-gate.mjs` | Gear gate snapshot written when the checklist is written |

**Method:** Static code-path audit. No runtime profile was captured in this pass. The findings are based on the actual call graph and existing user reports recorded in comments (2026-11-22, 2026-12-11). PR-GCP-1 adds measurement before any target is enforced.

---

## 1. Executive summary

There is no single slow function. A normal pack/unpack click currently does **all of this**:

1. Reads and parses several whole pack documents.
2. Writes several whole documents back, plus the trip draft through `TripGate`.
3. Invalidates the gear confirmation and re-hydrates Active Trip chrome.
4. Dispatches change events that refresh other cards.
5. Rebuilds the **entire** Gear Pack card HTML and replaces `slotEl.innerHTML`.
6. During that rebuild, runs hidden autofill work for both modes, re-scans the closet for missing gear, and re-derives hydration rows.
7. Schedules a full rebuild of the weight side card.

Autofill adds another layer: it loops over every row and writes the whole `td_gear_pack_picks` document once per row, then re-mounts the full card, snapshots the pack, and refreshes companions.

**Most likely dominant costs, in order:**

1. **GCP-01 — Full card re-mount on every row toggle.** Every tick throws away and re-parses the card markup.
2. **GCP-02 — Autofill offer counts and weights computed on every mount.** This runs even when the autofill sheet is closed, and does it for both Recommended and Ultralight.
3. **GCP-03 — Repeated whole-list engine scans per mount.** Missing-item scans and missing-row detection run several times, plus per-item tagging.
4. **GCP-04 — Whole-map writes inside row loops.** `listApply` and `packAll` write `td_gear_pack_picks` once per row, and a single toggle writes several maps.
5. **GCP-05 — Uncached reads and JSON parses inside loops.** Pick tier, weight overrides, worn state, used state, and draft are read repeatedly.
6. **GCP-06 — A checklist write also writes the trip draft and touches Active Trip chrome.** The local checklist save is coupled to the trip gate and server draft save.
7. **GCP-07 / GCP-08 — Extra rebuilds and event fan-out.** Side cards and modal companions rebuild; draft-save listeners can mount cards again without coalescing.

The recommended sequence is: measure first, remove repeated work and loop writes, coalesce renders, then replace full re-mount with incremental row updates.

---

## 2. Current action flows

### 2.1 Single row pack / unpack

Entry: checkbox branch in `handleCardClick` (`GearPackWidget.mjs`, around line 11990) → `gearPackChecklistMutation('toggle', …)` (`GearPackCore.mjs`, line 12602).

```
click
  → gearPackChecklistMutation('toggle')
      → _getPackedState(), _getGhostPacked(), _getWornState(),
        _getWeightOverrides(), raw parse of td_gear_used_state
      → edit in-memory maps
      → _writeChecklist(state)
          → _gearSet('td_gear_checklist')
              → _publishGearGate()
                  → TripGate.writeGateSection('gear', …)
                      → read/merge full draft
                      → localStorage.setItem(full draft)
                      → dispatch gate event
                      → schedule server draft save
          → _gearSet(checklist trip stamp)
          → _gearMarkChecklistReconciled()
          → _invalidateGearConfirmation()
          → atHydrateDeployBtn / atHydrateHeroTools
          → dispatch td:gear-closet-changed
          → _emitPackListChanged('write')  (microtask fan-out)
      → _writeGearMap('td_gear_used_state')
      → _setGhostPacked(ghosts)
      → _rememberPackedOwnership(state)  (may write snapshot)
      → _invalidateGearConfirmation(true)  (second pass)
  → mountGearPackWidget(slotEl, props)  (full card rebuild)
  → _refreshSideWidgets()  (schedules full weight-card rebuild)
  → deferred pack-list delivery may mount other live slots
```

Even a simple tick that was previously packed can write the checklist, trip stamp, gate draft, used map, and ghost map, and can trigger the confirmation/chrome path.

### 2.2 Autofill apply

Entry: `_gpApplyStrategyConfirmed` (`GearPackWidget.mjs`, line 2851) → `_gpSwitchModeWithList` (line 2772) → `_gpWriteStrategyList` (line 3076) → `gearPackChecklistMutation('listApply', …)` (`GearPackCore.mjs`, line 13498).

```
_applyStrategyConfirmed
  → paint busy state
  → wait two frames (_gpAfterPaint)
  → _gpSwitchModeWithList(mode)
      → _setGearMode(mode, { keepTicks: true })
          → localStorage writes mode
          → _emitPackListChanged('mode')
      → _gpWriteStrategyList(mode, prevMode)
          → rebuild/read strategy list (_gpStrategyRows → strategyPickRows)
          → read current checklist and previous picks
          → gearPackChecklistMutation('listApply')
              → loop N rows: _rememberPackPick()  → writes full picks map per row
              → loop N rows: _setGhostPacked payloads
              → _writeChecklist()  → full write + gate + events
              → _setGhostPacked(ghosts)  (full map)
              → _invalidateGearConfirmation(true)
  → _applyPackStrategy
      → _capturePackSnapshot()  (scans closet and packed rows)
      → mountGearPackWidget()  (full card rebuild, recomputes offers both modes)
      → _refreshSideWidgets()
      → _refreshEditModalForSlot()
  → deferred mode/write fan-outs may refresh other cards
```

### 2.3 Pack All / Unpack All / Category pack

- `gearPackChecklistMutation('packAll')` (`GearPackCore.mjs`, line 13060) loops `names`, calls `registerGhost`, which can call `_rememberPackPick` per row and `_rememberPlanRow` per plan row. Then it writes the full ghost map, used map, and confirmation.
- `gearPackChecklistMutation('unpackAll')` (line 13235) rebuilds and writes the full ghost map and used map, clears picks, and writes the checklist.
- The plan section click already wraps its multi-row write in `gearPackChecklistBatch` (`GearPackWidget.mjs`, line 11776), but the normal Edit Pack footer Pack All, group category pack, and bulk bridge do not.
- Each path then calls `mountGearPackWidget` and `_refreshSideWidgets`; several also call `_capturePackSnapshot`.

---

## 3. Findings

Severity means likely impact on the reported 2–3 second wait, not implementation effort.

| ID | Severity | Finding | Primary location |
|---|---|---|---|
| GCP-01 | Critical | Every row toggle re-mounts the entire card via `innerHTML` | `GearPackWidget.mjs:8283`, `:10775`, click branch around `:11990` |
| GCP-02 | Critical | Autofill counts, weights, and extra rows are computed for both modes on every mount | `GearPackWidget.mjs:2704`, `:10303`, `:10328` |
| GCP-03 | High | Repeated missing-item scans and per-item engine tagging in one mount | `GearPackWidget.mjs:8740`, `:8833`, `:9095`, `:9406`; `GearPackCore.mjs:7588`, `:10627` |
| GCP-04 | High | Whole documents written once per row in list apply / pack all | `GearPackCore.mjs:12578`, `:13060`, `:13498` |
| GCP-05 | High | Uncached parsing of picks, overrides, worn/used maps, snapshots, and draft inside loops | `GearPackCore.mjs:88`, `:4353`, `:9114`, `:9175`, `:12563` |
| GCP-06 | High | One checklist write also serializes the full trip draft and touches Active Trip chrome | `GearPackCore.mjs:263`, `:1980`; `js/trip-gate.mjs:456` |
| GCP-07 | Medium | Weight card and modal companions rebuild after pack actions | `GearPackWidget.mjs:1849`, `:1861`, `:6550`; `GearWeightWidget.mjs:591`, `:937` |
| GCP-08 | Medium | Multiple listeners can mount every live card with no coalescing | `GearPackWidget.mjs:313`, `:5057`, `:5140`, `:12820` |
| GCP-09 | Medium | The card markup is large and includes hidden overlays; replacing it costs DOM parsing and layout | `GearPackWidget.mjs:10440–10775`; `GearPackRender.mjs` |
| GCP-10 | Low | `gearPackChecklistProgress()` and universe scans are called in several places in one paint | `GearPackCore.mjs:1409`, `:1608`; `GearPackWidget.mjs:10140`, `:4449`, `:4761` |

### GCP-01 — Full card re-mount on every row toggle (Critical)

`mountGearPackWidget` (`GearPackWidget.mjs:8283`) is the only render path used by the checkbox handler. After a toggle it:

- re-runs plugin/mode checks and governance signature work;
- reads the draft, weather, strategy, packed state, ghosts, and closet;
- recomputes missing items and strategy rows;
- builds the entire card string;
- replaces `slotEl.innerHTML` (`:10775`);
- re-binds listeners, restores focus, and updates the mobile bar.

The card includes every category group, row detail popover markup, swap overlay, weight overlay, summary overlay, drift overlay, and hidden autofill sheet. Recreating all of that just to flip one checkbox is the main reason the visible tick waits for the whole rebuild.

**Recommendation:** Add an incremental row-update path for pack/unpack ticks (PR-GCP-7). Before that, make the full mount much cheaper (PR-GCP-2 to PR-GCP-6).

### GCP-02 — Autofill offer work runs on every mount (Critical)

In `mountGearPackWidget`, the autofill offer summary is built unconditionally while weather is available:

```js
// GearPackWidget.mjs:10328
stratWts = _gpOfferCounts({ recommended: {}, ultralight: {} });
```

`_gpOfferCounts` (`:2704`) loops over both `recommended` and `ultralight`. For each mode it:

- calls `_gpStrategyRows(mode)` (`:2923`);
- calls `strategyPickRows(mode)` (`GearPackCore.mjs:6740`), which builds the trip plan, walks every layer, and calls `_ownedRowForSlot` for each layer;
- `_ownedRowForSlot` (`GearPackCore.mjs:6503`) scans every owned closet item and calls `_satisfiesLayer` and `_ownsMode`;
- `_gpStrategyRows` also scans the owned/drawn rows for `rowForPick`;
- `_gpOfferCounts` builds `_gpOfferItemIndex()` once per mode and calls `_gpOfferRowFacts` for every row;
- `_gpOfferRowFacts` calls `gearResolvedWeight`, which calls `_getWeightOverrides()` and parses `td_gear_pack_weight_overrides` for each row.

Before that, the mount also loops over the filtered rows and calls `gearPackPickTier` per row (`:10303`). `gearPackPickTier` → `_getPackPicks()` reads and parses `td_gear_pack_picks` from storage every time (`GearPackCore.mjs:12563–12575`).

This happens on **every** pack/unpack tick, even though the autofill sheet markup is `hidden` and the user never opened it.

**Recommendation:** Build the offer summary lazily when the autofill sheet opens, or compute it once from a per-paint cache keyed by weather, draft, closet version, checklist, ghosts, picks, and mode. Reuse that same cached object for the count, weight line, dev preview, and the actual Apply press.

### GCP-03 — Repeated whole-list scans and per-item tagging (High)

`mountGearPackWidget` calls `_detectMissingMandatory` at least three times in different branches:

- initial gap scan (`:8740`);
- manual advice gap scan (`:8833`);
- auto-mode missing scan after filtering (`:9406`).

`_detectMissingMandatory` (`GearPackCore.mjs:10627`) loops every item and calls `_satisfiesLayer` for several layers per item. `_satisfiesLayer` calls `_layer`, `_catOfItem`, and name checks each time. On a large closet this is a repeated O(items × layers) pass.

Then the mount loops the filtered rows and calls `_tagItem(item, wxCtx)` for every item (`GearPackWidget.mjs:9095`). `_tagItem` (`GearPackCore.mjs:7588`) asks for the trip plan, `matchForBandActivity`, category plan, shape trim, and layer classification. `_tripPlan` is cached per condition key, which helps, but the per-item matching work is still repeated on every mount.

`_gpHydRows()` is also called in the mount (`:9676`) and again from the plan section click (`:11695`). It resolves the trip scenario and derives hydration rows each time.

**Recommendation:** Add a single per-mount `renderContext` that memoizes:

- `draft`, `wxCtx`, and `_tripPlan` (already cached by key);
- `packedKeys`, `presentKeys`, and checklist entries;
- `missingItems` / `_detectMissingMandatory` results for the inputs used;
- `_gpHydRows()` and derived rows;
- `_tagItem` results keyed by item name + trip condition;
- `gearPackChecklistProgress()` and the gear universe set;
- `_gpOfferItemIndex()`.

Pass these values down instead of calling the helper again at each site.

### GCP-04 — Whole-map writes inside row loops (High)

`_rememberPackPick` (`GearPackCore.mjs:12578`) reads the whole picks map, edits one key, and writes the whole map. In `listApply` (`:13498`), the new-list loop calls `_rememberPackPick(lName, lMetaRow.tier)` for each row. On a fresh apply, each row changes the map, so an N-row apply does N `localStorage.getItem` + `JSON.parse` + `JSON.stringify` + `localStorage.setItem` cycles for one document.

`packAll` (`:13060`) has the same pattern:

- `registerGhost` calls `_rememberPackPick` for each row with a tier;
- `_rememberPlanRow` (`:4144`) can rewrite plan-row documents for each plan row;
- after the loop, the mutation writes the full ghost map and used map.

`gearPackChecklistBatch` exists (`GearPackCore.mjs:1946`) and is used for the plan-section click, but it only collapses `_writeChecklist` inside the batch. Auxiliary maps still write immediately. The Edit Pack footer Pack All, category pack, and shared bulk bridge do not use the batch at all.

**Recommendation:** Make the batch own all pack documents: checklist, ghosts, used, worn, overrides, picks, plan rows, snapshot, trip stamp, and gate section. Add in-batch map helpers (`rememberPickInBatch`, etc.) that mutate the pending map once and flush once. Wrap every multi-row action in `gearPackChecklistBatch`. Keep the single-writer rule: no caller writes storage directly.

### GCP-05 — Uncached reads and parses inside loops (High)

Some storage reads already use raw-string caches:

- `_getPackedState` (`GearPackCore.mjs:5084`);
- `_getGhostPacked` (`:3162`);
- `_getPackExcluded` (`:4386`).

Several hot reads do not:

| Helper | Line | Hot call path |
|---|---|---|
| `_readDraft` | `:88` | `_tripShape`, `_tripActivityKey`, `_tagItem`, policy checks |
| `_getWeightOverrides` | `:4353` | `gearResolvedWeight` per offer row and per rendered row |
| `_getPackPicks` / `gearPackPickTier` | `:12563`, `:12574` | per filtered row during offer-extra build |
| `_getWornState` | `:9114` | mutation read and render |
| `_getUsedState` | `:9175` | mutation read and dead-weight surfaces |
| `_readPackSnapshot` | `:4551` | snapshot, pre-apply check, ownership updates |

`_getOwnedClosetItems` (`:12086`) calls `gearClosetStore.read()` and returns `.slice()` each time. That is a cheap array copy if the store is cached, but `_getGearItems` (`:3110`) then calls `gearPackCollapsePlanSpellings` on the trip plan list and rebuilds the merged list. It is called from several paths in one mount (governance signature, row build, offer index, snapshot).

**Recommendation:** Add raw-string versioned caches for the uncached reads, matching the existing `_getPackedState` / `_getGhostPacked` pattern. Key by resolved storage key + raw text so the trip and simulator documents stay separate. Do not cache across a write without invalidating by raw text or updating the cache on write. Also pass `overrides` and `picks` into helpers instead of re-reading them per row.

### GCP-06 — Checklist write is coupled to trip draft persistence and chrome hydration (High)

`_writeChecklist` (`GearPackCore.mjs:1980`) is the single checklist writer. On every non-batched write it:

1. calls `_gearSet('td_gear_checklist', …)`, which calls `_publishGearGate(value, surface)` (`:263`) for the checklist key;
2. `_publishGearGate` JSON-parses the checklist again, builds up to 500 gate rows, and calls `TripGate.writeGateSection('gear', …)`;
3. `writeGateSection` (`js/trip-gate.mjs:456`) merges the gate into the full draft, writes the full draft to `localStorage`, dispatches a gate event, and schedules a server draft save (`_saveServer`);
4. writes the checklist stamp;
5. re-computes the checklist signature and invalidates/updates confirmation;
6. calls `atHydrateDeployBtn` and `atHydrateHeroTools`;
7. dispatches `td:gear-closet-changed`;
8. emits the pack list change (microtask).

Then `gearPackChecklistMutation` calls `_invalidateGearConfirmation(true)` again at the end (`:13781`). When a pack is confirmed, `_writeChecklist` may write the confirmation once, and the mutation forces it a second time. The `td:gear-closet-changed` listener also calls `gearPackChecklistChangedSinceConfirm()` + `_invalidateGearConfirmation()` (`:13810–13815`).

**Recommendation:**

- Keep the gate snapshot correct, but publish it once per batch, not once per checklist write.
- Avoid writing the full trip draft on every tick if a debounced gate publish can produce the same result. Preserve the contract that the gate carries the final checklist.
- Remove the duplicate `_invalidateGearConfirmation` call in the mutation path; keep one owner for invalidation.
- Re-hydrate Active Trip chrome once per committed change, not twice.

### GCP-07 — Side card and modal companions rebuild after actions (Medium)

After a row toggle, `_refreshSideWidgets()` (`GearPackWidget.mjs:1849`) calls `_gpRefreshSideStackCards()` (`:6550`), which schedules `mountGearWeightWidget` on the next animation frame. That card rebuilds with `slotEl.innerHTML = html` (`GearWeightWidget.mjs:937`) and calls `gearPackChecklistProgress()` (`:698`), so the weight calculation and universe scan run again.

Autofill and strategy changes also call `_refreshEditModalForSlot()` (`GearPackWidget.mjs:1861`), which calls the edit modal controller's `refresh()`. The modal's companions are mounted, not patched (`_gpRefreshEditModalCompanions`, around `:5015`). This is intentional for correctness, but it adds another full rebuild.

**Recommendation:** After tick-level updates, patch the weight card's numbers instead of re-mounting it, or skip the refresh when the pack's carried/worn/consumed totals did not change. For autofill, let the deferred pack-list delivery own the companion refresh instead of calling both paths synchronously.

### GCP-08 — Event fan-out can trigger repeated mounts (Medium)

`_gpOnDraftSaved` (`GearPackWidget.mjs:313`) loops every live pack slot and calls `mountGearPackWidget`. It is wired to multiple events, including `td:meals-changed`, `td:hnp-plan-adjust-changed`, `td:hnp-consumption-changed`, and `at:draft_saved` (`:12833–12842`). Hydration listeners at `:12820–12829` also re-mount.

One upstream action can announce more than one of these events. There is no per-slot frame coalescing on `_gpOnDraftSaved` and no "last write wins" queue.

`_emitPackListChanged` is deferred and coalesced (good), and `_gpRefreshLiveCards` checks `slot.__gpPaintedGen` to skip the writer slot (good). But every other live slot can still receive a full mount, and the writer still mounts synchronously before the deferred delivery.

**Recommendation:** Route all card repaint requests through one per-slot scheduler (`scheduleGearPackMount(slot, props)`) that coalesces to one mount per animation frame. Mark the writer's slot at the generation it will paint, and let the scheduler skip it. Keep the generation guard for correctness.

### GCP-09 — Card markup size and hidden overlays (Medium)

The render builds a large HTML string that includes every category group, row detail popover, swap drawer, weight picker, summary modal, drift modal, and the hidden autofill sheet (`GearPackWidget.mjs:10440–10775`). Replacing the whole subtree on every tick forces HTML parsing, style recalculation, and layout for nodes the user is not interacting with.

**Recommendation:** After PR-GCP-2 to PR-GCP-6 reduce the data work, move to incremental DOM updates (PR-GCP-7). As an intermediate step, keep static overlays built once outside the re-rendered list region, or reuse the existing overlay nodes.

### GCP-10 — Progress/universe scans repeated in one paint (Low)

`gearPackChecklistProgress` (`GearPackCore.mjs:1409`) builds the gear universe and scans checklist/ghost rows when the caller does not pass precomputed data. It is called from the card mount (`GearPackWidget.mjs:10140`), the summary card (`:4449`), advice paths (`:4761`), and side surfaces. In one paint several callers can ask the same question.

**Recommendation:** As part of the render context in GCP-03, compute one progress object and pass it to the summary builder, mini preview, mobile bar, and side refresh. Keep the public seam unchanged.

---

## 4. Suggested performance budgets

Calibrate these with PR-GCP-1 before making them CI gates. These are interaction targets, not promises of current speed.

| Action | Target | Work limits |
|---|---|---|
| Single row pack/unpack (60-item closet, 40-row list) | Visible tick within one frame; settled state under 150 ms on a mid-range phone | 1 card update; 0 full card re-mounts after PR-GCP-7; 1 render pass |
| Pack All / Unpack All (40 rows) | Under 400 ms | 1 checklist write; 1 ghost write; 1 used write; 1 card update; no per-row storage write |
| Autofill apply (20 rows) | Under 500 ms | 1 picks write; 1 checklist write; 1 ghost write; 1 card update; offer summary computed once |
| Event storm (3 related events in one frame) | One card mount per slot | 1 mount per slot per frame |

**Work-count guards are better than wall-clock assertions in unit tests.** A test that counts mounts and `localStorage.setItem` calls is deterministic on CI; a millisecond threshold is not.

---

## 5. PR plan

Each PR should keep the existing behavior and tests green. Do not weaken gate publishing, checklist ownership, or simulator/trip separation to gain speed.

### PR-GCP-1 — Add measurement and work budgets

**Goal:** Get a baseline and prevent regressions.

**Changes:**

- Add optional, dev-only timing around the mount phases in `GearPackWidget.mjs` (data prep, missing scan, offer summary, HTML build, DOM write, side refresh). Use the existing developer identity or an injectable test sink; no new browser global and no production `console.log`.
- In the Node test harness, add counters for:
  - `mountGearPackWidget` calls per action;
  - `mountGearWeightWidget` calls;
  - `localStorage.setItem` calls by key;
  - `JSON.parse` calls for pack maps;
  - calls to `strategyPickRows`, `_detectMissingMandatory`, `_tagItem`, `_gpHydRows`.
- Add deterministic work-count tests for single toggle, Pack All, Unpack All, and autofill apply on a fixture with a realistic closet (for example 60 items, 40 checklist rows).
- Record the baseline in this document or a short baseline note before optimizing.

**Acceptance:** Baseline counts are captured in tests; no behavior changes; `npm run lint` passes.

### PR-GCP-2 — Cache pack reads by raw string

**Goal:** Remove repeated full-document parses from hot paths.

**Changes:**

- Add raw-string caches for `_getPackPicks`, `_getWeightOverrides`, `_getWornState`, `_getUsedState`, `_readPackSnapshot`, and `_readDraft`, following the existing cache shape used by `_getPackedState` and `_getGhostPacked`.
- Key each cache by the resolved storage key and raw text, so trip and simulator documents cannot share an entry.
- Return copies where callers mutate the object, or make the read-only contract explicit.
- Pass `overrides` and `picks` into `gearResolvedWeight`, `gearPackPickTier`, and offer helpers where the caller already has them. Avoid per-row parsing.
- Update caches on writes or let the raw-text check invalidate them.

**Tests:** cache invalidation after a write; simulator vs trip split; corrupt JSON still returns an empty map; existing `GearPackCore.tests.js` ownership tests pass.

**Expected impact:** Removes O(rows) `JSON.parse` calls per render and per autofill apply.

### PR-GCP-3 — Compute autofill offer summary lazily and once

**Goal:** Stop paying for the autofill sheet when the user is just ticking rows.

**Changes:**

- Remove the unconditional `_gpOfferCounts` call from the mount (`GearPackWidget.mjs:10328`).
- Build the offer summary on first open of the autofill sheet, or compute it in one render-context memo shared by the count, weight line, dev preview, and Apply press.
- Cache by a signature that includes draft/weather conditions, strategy mode, closet version, checklist/picks/ghosts, and hydration plan inputs.
- Keep `_gpSheetLists[mode]` in step with the cached summary and clear it when the list changes.
- Ensure the sheet count, weight, preview, and written rows still come from one `_gpStrategyRows(mode)` result.

**Tests:** `GearPackWidget.tests.js`, `GearPackCore.tests.js`, `audit:gear-pack-offer-parity`, `audit:gear-parity`; add a test that opening the sheet computes the summary once for both modes and applying writes the same list it showed.

**Expected impact:** High. This removes the heaviest per-mount work for ordinary pack/unpack.

### PR-GCP-4 — One render context per mount

**Goal:** Stop running the same scans several times in one paint.

**Changes:**

- Create a per-mount render context object holding `draft`, `wxCtx`, `tripPlan`, `packed`, `ghost`, `packs/overrides`, `presentKeys`, `missingItems`, `hydRows`, `progress`, `universe`, and the offer item index.
- Memoize `_detectMissingMandatory`, `_gpHydRows`, `_tagItem` (by item name and trip condition), and `gearPackChecklistProgress` for that context.
- Replace repeated calls at `GearPackWidget.mjs:8740`, `:8833`, `:9676`, `:10303`, `:10328`, and `:11695` with context reads.
- Hoist `_gpOfferItemIndex()` out of the per-mode loop.
- Keep helpers pure and keep the existing exports; the render context is internal to the mount.

**Tests:** row-for-row parity with the existing `GearPackWidget.tests.js` and `audit:gear-parity`; work-count test asserts one missing scan per input and one hydration derivation per mount.

**Expected impact:** High for large closets and overnight trips with hydration rows.

### PR-GCP-5 — Batch all pack documents in bulk paths

**Goal:** One action writes each document once.

**Changes:**

- Extend `gearPackChecklistBatch` (`GearPackCore.mjs:1946`) to collect pending maps for picks, plan rows, ghosts, used, worn, overrides, snapshot, trip stamp, and gate section.
- Add in-batch helpers for `_rememberPackPick`, `_forgetPackPick`, `_rememberPlanRow`, and `_forgetPlanRow`; flush only the final map once.
- Wrap `listApply`, `packAll`, `category`, `unpackAll`, and `clear` in a batch from the widget call sites, not only the plan-section handler.
- Keep confirmation invalidation and gate publication after the final map is assembled, once.
- Do not change the logical result of any action; this is write coalescing only.

**Tests:** deterministic test that a 20-row `listApply` performs one write to `td_gear_pack_picks`, `td_gear_checklist`, `td_gear_packed_missing`, and `td_gear_used_state`; existing confirmation and cross-surface tests pass; add malformed-map guard tests.

**Expected impact:** High for autofill and Pack All; removes N× full-document serialization.

### PR-GCP-6 — Coalesce mounts and remove duplicate fan-out

**Goal:** One user action produces one card update.

**Changes:**

- Add a per-slot mount scheduler (one animation frame) used by `_gpOnDraftSaved`, the hydration listeners, `_gpRefreshLiveCards`, and explicit post-action mounts.
- Let the writer's slot record the generation it is about to paint so the deferred pack-list delivery skips it; keep the existing generation check.
- Stop calling an immediate mount and then letting the deferred delivery mount the same slot again.
- Remove the duplicate `_invalidateGearConfirmation(true)` in `gearPackChecklistMutation` when `_writeChecklist` already invalidated, or centralize invalidation at the end of the batch.
- Publish the gear gate once per batch; keep the final gate snapshot identical.
- Re-hydrate Active Trip chrome once per committed change.

**Tests:** count mounts and storage writes for a single toggle, a Pack All, an autofill apply, and a 3-event draft storm; assert one mount per slot per frame and unchanged final DOM/count state.

**Expected impact:** Medium to high; removes duplicate rebuilds and redundant confirmation work.

### PR-GCP-7 — Incremental row update for pack/unpack

**Goal:** Stop rebuilding the whole card for one checkbox.

**Changes:**

- Add a small update function in `GearPackWidget.mjs` / `GearPackRender.mjs` that patches:
  - the row's checkbox aria state and `.gp-checked` class;
  - the row's strike/visual state;
  - the group/category count;
  - the footer/mini progress counts and bar;
  - the active filter count.
- Use the existing `gearPackChecklistMutation` result to decide whether a structural change happened (add/remove/rename/ghost created, plan row changed). Only those actions call the full mount.
- Keep the full mount as the authoritative fallback for any uncertain state (unknown key, hidden row, modal open, plan row amount change).
- Preserve focus, keyboard activation, screen-reader state, and reduced-motion behavior.
- Update the weight card in place when only tick state changed, or skip if its totals did not change.

**Tests:** DOM click tests for tick/untick, aria-checked, counts, weight card sync, focus retention, and modal state; regression test that a normal tick makes zero `slotEl.innerHTML` replacements.

**Expected impact:** Highest visible improvement. The click should paint on the next frame even with a large closet.

### PR-GCP-8 — Split the action/offer/render seams and add a regression guard

**Goal:** Make the faster path maintainable and keep it fast.

**Changes:**

- Extract the offer summary builder, render-context builder, and pack-read cache out of the two god files into focused modules (or at least separate exported sections) with tests. Keep existing public seams and storage ownership unchanged.
- Add deterministic work-budget tests to the normal widget test suite (mount count, write count, parse count, engine scan count). Do not enforce flaky millisecond thresholds in unit CI.
- Keep the audit doc's budget table updated with measured baseline and post-change numbers.
- Run the owning gates: `GearPackWidget.tests.js`, `GearPackCore.tests.js`, `GearWeightWidget.tests.js`, `GearPackEditModal.tests.js`, `audit:gear-storage-ownership`, `audit:gear-pack-offer-parity`, `audit:gear-parity`, `audit:gear-vocab-drift`.

**Acceptance:** the extracted modules have tests; work budgets pass; all gear gates pass.

---

## 6. Adjacent cleanup found during the audit

These are not the main performance cause, but they should be fixed while touching the code:

1. **Duplicate `var lstCat` declaration in `listApply` step 2b** — `GearPackCore.mjs:13730` and `:13740`. The first holds the category string; the second overwrites it with `_suggestForName(lst)` (a catalogue entry or null). Rename the second variable (`catalogEntry`) so the category guard stays readable and cannot be broken by a later edit.
2. **Stale `_gpSheetLists` cache risk — done.** The press writes the list the sheet showed. The lazy summary clears `_gpSheetLists` on each mount and on every pack list change, and a test covers the clear after a mode-switch apply.
3. **`_getGhostPacked` returns the cached object on the first read, but a clone on later reads** (`GearPackCore.mjs:3162`). Align the contract (always clone, or document read-only) so a caller cannot mutate the cache by accident.
4. **Double confirmation invalidation — done.** `gearPackChecklistMutation` skips the non-forced invalidation inside its own `_writeChecklist` call and owns the single forced invalidation at the end. Batched writes still invalidate from the batch flush.
5. **`_capturePackSnapshot` runs after several actions** and scans the closet/packed rows for alternatives. If PR-GCP-7 avoids remounting on ticks, keep the snapshot update on the real mutation path, not on the paint path, and measure its cost separately.

---

## 7. What not to do

- Do not skip the gear gate snapshot to save time; the gate is the trip's canonical gear record.
- Do not stop invalidating the gear confirmation on a real edit; the confirmation would describe a different pack.
- Do not weaken `audit:gear-parity`, `audit:gear-pack-offer-parity`, or the own-write tests to make a faster path pass.
- Do not keep a second cache that is refreshed only by one caller; use raw-text versioning or the single writer seam.
- Do not add a `localStorage` read cache that ignores the simulator/trip storage key split.
- Do not measure only on a desktop with a tiny closet; use the fixture sizes from PR-GCP-1.

---

## 8. Recommended order

1. **PR-GCP-1** — measure and lock a baseline.
2. **PR-GCP-2** — cache hot reads; low risk, helps every path.
3. **PR-GCP-3** — make autofill offer work lazy; biggest cheap win for pack/unpack.
4. **PR-GCP-4** — one render context; removes repeated engine scans.
5. **PR-GCP-5** — batch writes in bulk actions; fixes autofill/Pack All spikes.
6. **PR-GCP-6** — coalesce mounts and remove duplicate fan-out.
7. **PR-GCP-7** — incremental row updates; makes single ticks feel instant.
8. **PR-GCP-8** — extract and add deterministic regression guards.

Do PR-GCP-2 through PR-GCP-6 before PR-GCP-7. Incremental DOM patching is easier to verify when the full mount is already fast and predictable.

---

## 9. Implementation status (2026-12-17)

- **PR-GCP-1 — done (deterministic work-counts).** Focused tests cover batched writes, cache invalidation, lazy offers, mode-switch preparation, deferred row rebuild, handled modal bulk presses, inline category/group patches, and the paint memo. No browser timing harness was run; the budgets stay work-count assertions, not millisecond gates.
- **PR-GCP-2 — done.** Raw-text caches cover draft, overrides, snapshot, worn/used maps, picks, exclusions, and ghosts. Read-only views avoid per-row clones; mutating callers still get copies.
- **PR-GCP-3 — done.** Normal browsers build the offer summary only when the sheet opens or a mode switch needs it. The shared offer context is reused by both modes, and the stale sheet list is cleared on each mount.
- **PR-GCP-4 — done.** Per-row layer/category classification is precomputed once for the missing-mandatory scan, the offer path shares one context and one pack-pick map, progress scans build the closet key set once and reuse a read-only ghost map, the weight card reads the override/worn maps once per paint, a paint-scoped read cache collapses repeated storage reads until a write clears it, and a paint memo now returns one progress answer and one hydration-row set per paint (cleared by any pack write).
- **PR-GCP-5 — done.** Bulk actions batch all pack documents. Advice starter adds, strategy apply, and plan-meal refile loops now use the same batch seam.
- **PR-GCP-6 — done.** Event fan-out coalesces to one mount per slot per frame.
- **PR-GCP-7 — done (checklist rows and bulk actions).** A row toggle paints its tick at once and defers the full card rebuild to a later frame. A normal checklist row now rebuilds only its category group and suppresses the full card remount; the card's summary overlay refreshes before opening if the card was patched in place. A category header's Pack all button also rebuilds only its group when that category has no recommendation rows; categories with recommendation rows, plan rows, and other bulk actions still use the deferred full paint. The Edit Pack footer's Pack All and Unpack All now rebuild their category groups in place (then refresh the head, footer and side column) when the canvas has no recommendation rows and the row set does not change; a structural change keeps the full canvas re-mount. The remaining full mounts are intentional fallbacks for structural row changes (recommendation promotion, plan rows, add/remove).
- **PR-GCP-8 — done (scoped).** The in-place bulk-patch decision moved to its own tested module (`GearPackBulkPatch.mjs`) and the widget uses it. Deterministic work-count guards are in place across the suite (memo, inline patches, handled modal bulk presses, batched writes). The offer-summary and render-context code remains in the existing files.
- **Native Edit Pack panel side column (2026-12-17).** The modal builds one `gearPackWeightPanelSnapshot()` per companion refresh and renders the weight (`renderGearPackWeightPanelSection`) and advice (`renderGearPackAdviceSection`) sections directly from that snapshot inside one paint-scoped read cache. The advisory and footer also read the same packed state, progress, and packed-key set. In Dead Weight mode, the companion and advisory share one view model per refresh. The standalone `window.mountGearWeightWidget` stays for Active Trip's side stack. A regression test asserts one snapshot, one shared progress object, shared footer keys, shared Dead Weight view model, and no standalone widget mount from the modal.
