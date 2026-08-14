# GearPackWidget — Flow & Working Notes

> **Purpose:** A living document describing how `src/views/widgets/GearPackWidget.mjs`
> actually works (data flow, render pipeline, interactions, persistence) and the
> issues / open questions we have found so far. **This is a working doc — complete
> it as bugs are confirmed.** When a bug is confirmed, move it to
> [Confirmed issues](#confirmed-issues) with a short repro; keep
> [Suspected issues](#suspected-issues--open-questions) for things not yet verified.

**Source of truth:** `src/views/widgets/GearPackWidget.mjs` (~2,500 lines, single file).
**Mockup reference:** `proposal/gear_pack_concept_v3.html` (V3 parity target).
**Mount point:** Focus grid slot `slot-gearpack-at` on the Active Trip view
(ActiveTripView), and the dashboard Gear Pack slot. Registered as `'GearPack'` in
`WidgetRegistry`.

---

## 1. What the widget does

The Gear Pack card is the trip-gear packing checklist:

- Shows the trip's gear grouped by category, each row with a pack checkbox, weight,
  worn/carry toggle, swap, delete, detail popover.
- Surfaces **missing mandatory recommendations** (e.g. "no baselayer in the pack") as
  `NOT IN CLOSET` rows that can be packed directly (ghost pack) or added to the closet.
- Weather-driven: forecast pills, "Packing Advisory" banner, MUST/AUTO badges, auto-pins,
  and a demo/API-key notice.
- Progress bar, packed count, "Pack all" / "Unpack all" per category, Clear packed,
  Auto-balance, Quick Add search, a confirm bar ("Confirm Gear Packed"), a swap drawer,
  and a mobile sticky summary bar.

---

## 2. Data sources (cascade order)

Read at mount, first non-empty wins:

| # | Source | What it provides |
|---|---|---|
| 1 | `window.lastApiResult.totalList` | Trip-specific gear list with packed state (MissionPlanner output). **Units: kg in planner output** — see [Suspected issues](#suspected-issues--open-questions). |
| 2 | `window.GearRepository.getAll()` | Closet gear (server-backed). **Units: grams.** |
| 3 | `_getOwnedClosetItems()` → `localStorage['td_gear_closet']` / `td_all_gear` | Closet fallback. **Units: grams.** |
| 4 | `window.__tdWeatherService.getWeatherData(origin, false, src)` | Live weather for forecast pills + advisory. |
| 5 | `localStorage['td_shell_designer_draft']` | Trip draft (origin, intensity, tempHigh/tempLow, precipChance, windMax…) — used for weather context + MUST/AUTO when no live data. |

Packed state comes from `_getPackedState()`:

1. **`localStorage['td_gear_checklist']`** — the LIVE checklist, `{ name: true }`.
   Key presence wins even when `'{}'` (so "Clear packed" can't be resurrected by the
   plan snapshot). Legacy array shapes are healed to a map.
2. Fallback: `lastApiResult.getPackedItems()` (fn) or `lastApiResult.packedItems`
   (array/object) — only consulted when the user never touched the checklist.

---

## 3. Mount flow (`mountGearPackWidget(slotEl, props)`)

Order of operations:

1. **Resolve context.** `showConfirm` = `props.showConfirm` OR slot id is
   `slot-gearpack-at` OR the slot lives inside `#at-canvas-grid, #at-inspector-panels`.
2. **Read inputs.** `draft = _readDraft()`; `wxCtx = _getWeather(draft)`;
   `allItems = _getGearItems()`; `packed = _getPackedState()`.
3. **Merge ghost-packed items** (`td_gear_packed_missing`) back into `allItems`
   (name → `{cat, wt}`), inserted at the **start of their category**
   (`_insertAtCategoryStart`) so reloads don't reorder the pack.
4. **Detect missing mandatory gear** (`_detectMissingMandatory(allItems, wxCtx)`).
5. **Normalize + keep every named item** (`filtered`). Every item with a name is kept;
   no category is dropped (previously a 6-key canonical allowlist silently dropped
   Footwear / Packs / Hydration & Cooking / Shelter & Sleep / no-category items).
6. **Categorize** (`categorized[cat]`): canonical keys (incl. emoji-suffixed
   `'Clothing 🧥'`) normalize to the canonical first-token key; non-canonical categories
   keep their **raw label** (no misleading first-token merge).
7. **Counters:** `mustCount`/`autoCount` (weather tags), `totalItems`, `packedCount`,
   `pct`, and mobile carry-weight (packed, non-worn).
8. **Build HTML** (see [Render pipeline](#4-render-pipeline)).
9. **`slotEl.innerHTML = html`**, update mobile bar, wire delegated click + keydown
   handlers + quick-add input listeners.
10. On every mutation: `mountGearPackWidget(slotEl, props)` is re-invoked (wholesale
    re-render) + `_refreshSideWidgets()` remounts the side weight/category widgets.

---

## 4. Render pipeline

Top-to-bottom DOM order inside the card:

1. **Header** — title `🎒 Gear Pack`, `packed/total` badge, `✕ Clear packed`,
   `⚖ Auto-balance`.
2. **Mini preview** (`data-gp-mini`) — compact stat row for the collapsed/⋯ state.
3. **Weather context** (`_weatherContext`) — Scenario B amber banner when no weather,
   else "Packing Advisory" with counts (`N not in closet`, `N in closet — pack`,
   `N auto-flagged`, `N auto-recommended`).
4. **Demo notice** (`_weatherDemoNotice`) — yellow `DEMO data · API key required`
   row when `PluginKeyAvailability.computeStatus('weather').demo` (canonical demo
   strategy; routes to Preferences → API Keys).
5. **Forecast pills** (`_forecastPills`) — Max Temp / Min Temp / Wind / Precip / Sky.
6. **Progress bar** — fill % + `packed/total`.
7. **Quick Add bar** (`_buildQuickAddBar`) — canonical search input + clear button +
   results dropdown (searches closet by name or category, top 6).
8. **Gear groups** (`_buildItems`) — see [Category groups](#41-category-groups).
9. **Pin row** — `N auto-flagged from forecast conditions` + `Open Gear Closet`, or the
   no-weather variant.
10. **Confirm bar** — `✓ Confirm Gear Packed (n/total)` when `showConfirm`,
    pre-deploy, not confirmed, and there are items; `✓ Gear checklist confirmed`
    when done. (Reads `td_active_trip_confirm_state`.)
11. **Swap drawer** — card-scoped overlay, `hidden` by default.

### 4.1 Category groups

Each `data-gp-cat` group: header (icon + label + `n items` count, `📦 Pack all` /
`📦 Unpack all`, `✚` add-icon, chevron) + rows.

**Row order within a group:** missing/owned-match recommendation rows FIRST, then real
item rows. Rows render in `allItems`/`filtered` order (a packed ghost is inserted at the
top of its category so it stays where its missing row was).

### 4.2 Row types

| Row | When | Actions |
|---|---|---|
| Real item row (`data-gp-item`) | Item in the pack list | checkbox (pack/unpack), worn/carry toggle (clothing layers), ⓘ detail popover, 🔄 swap drawer, ✕ remove, weight |
| Owned-match rec row (`gp-item-must`) | Missing rec with a closet match (`_closetMatch`) | checkbox/row → pack the **real** closet item, 🔄 swap, `📥 Pack` span |
| Unowned rec row (`gp-item-missing`) | Missing rec, no closet match | checkbox/row → **ghost pack** (typical weight + warn toast), 🔄 swap, `+ Add to Closet` only (no `📥 Pack` span) |

Badges: red `⚠ MUST`, yellow `✦ RECOMMENDED`, purple `NOT IN CLOSET`. Each row carries
the matching tint + left color strip. `gp-sub` caption = subcategory only (no category
prefix), or layer-label fallback.

**Row layout (fixed columns):** every `.gp-item` row is a CSS grid with fixed tracks —
`3px strip | 28px thumb | 20px checkbox | name/sub (flexible, ellipsized) | 56px worn
pill | 46px weight | 86px row-actions | auto action-CTA`. Each child is pinned to its
column (`grid-column`), so rows that lack a column (non-wearable items have no worn
pill; real rows have no CTA) keep an empty track and nothing shifts — names, pills,
weights and actions line up vertically across the whole pack. A `max-width:520px`
media query narrows the fixed tracks slightly for mobile.

### 4.3 Missing mandatory detection (`_detectMissingMandatory`)

Heuristic, name/layer-keyword based. Checks the pack for required layers:

- **Clothing:** active baselayer, bottom layer (pants/shorts), shoes, socks (cool/cold),
  gloves (≤3°C), beanie (≤5°C), insulation (≤5°C or day ≤14°C), rain shell (wet).
- **Sleep:** pad + bag when sleep context present.
- **Shelter:** tent/tarp when sleep/shelter context present.

Then for each missing rec, scans the owned closet for the first item satisfying the
layer (`_satisfiesLayer`) and attaches `_closetMatch` (that match excludes
already-in-pack names). Missing recs carry `_reason`, `_layer`, `_thumb`, typical weight
(`TYPICAL_LAYER_WEIGHTS`), and worn/carry hint (`WORN_LAYER_CLS`).

---

## 5. Interactions (delegated click dispatch, in order)

One `click` listener on the card; first matching branch wins:

1. Close any open detail popover (outside-click).
2. `[data-gp-clear-all]` — clear checklist (`{}`), snapshot, re-mount.
3. `[data-gp-auto-balance]` — pack all + mark worn layers, re-mount.
4. `[data-gp-qa-add]` — quick-add result → `_addItemToPack` (real closet item).
5. `.gp-qa-clear` — clear search input.
6. `[data-gp-worn]` — toggle worn/carry (`td_gear_worn_state`), re-mount.
7. `[data-gp-toggle]` — collapse/expand group (excludes pack-btn + add-icon).
8. `[data-gp-cb]` — real-row checkbox: toggle checklist, sync `totalList.packed`,
   cleanup ghost entry when unpacking, re-mount.
9. `[data-gp-pack-cat].gp-pack-btn` — header **Pack all / Unpack all** (scoped to the
   header button so row/checkbox clicks never hijack into a whole-category toggle).
10. `[data-gp-missing-swap]` — open swap drawer for a missing rec.
11. `[data-gp-pack-closet]` — pack the real closet item (owned-match row).
12. `[data-gp-action="open-gear-closet"]` — plain link opens the gear panel; inside a
    `.gp-item-missing` row it opens the Add-Gear dialog **pre-filled** (name +
    category) and auto-packs on save (two dialog paths: `globalShowAddGearModalWithPrefilledItem`
    and legacy `globalShowEditGearModal`).
13. `[data-gp-pack-missing]` — **ghost pack** a NOT-IN-CLOSET rec
    (`_addGhostItemToPack`: insert into `totalList` at category start, checklist=true,
    ghost map `{cat, wt}`, warn toast "⚠ Packed — not in your closet").
14. `[data-gp-confirm]` — `globalFinishPacking()` (or `_persistConfirm` fallback),
    snapshot, re-mount.
15. `[data-gp-swap]` — open swap drawer for a real row.
16. `[data-gp-swap-opt]` — apply swap (`_applySwap`): rewrite `totalList` entry (or
    push for missing source), migrate packed/worn/ghost state, re-mount, highlight row.
17. `[data-gp-swap-close]` / backdrop — close drawer, restore focus.
18. `[data-gp-delete]` — remove from `totalList` + checklist + worn + ghost map.
19. `[data-gp-detail]` — toggle detail popover.
20. `[data-gp-focus-qa]` (group `✚`) — focus quick-add prefilled with the group's
    category label.

**Keyboard:** Esc closes the swap drawer; Enter/Space on a checkbox (`[data-gp-cb]` or
`[data-gp-cb-pack]`) clicks it (pack via bubbling to the row action).

---

## 6. Persistence keys

| Key | Shape | Owner |
|---|---|---|
| `td_gear_checklist` | `{ name: true }` | packed state (authoritative) |
| `td_gear_worn_state` | `{ name: true }` | worn/carry per item |
| `td_gear_packed_missing` | `{ name: { cat, wt } }` | ghost-packed NOT-IN-CLOSET items |
| `td_gear_pack_snapshot` | `{ v, ts, items, layers, alts }` | closet-drift baseline |
| `td_active_trip_confirm_state` | `{ weatherConfirmed, packedComplete, tripState }` | confirm bar state |
| `td_shell_designer_draft` | draft object | read-only weather/context input |
| `td_gear_closet` / `td_all_gear` | closet array | read-only fallback gear |

---

## 7. Closet-drift alerts (Active Trip)

`gearPackCheckClosetDrift()` compares the current closet against the baseline snapshot
(`td_gear_pack_snapshot`, captured on mount/confirm/clear/balance):

- **Weight edits** on packed items (`weight: [{name, oldWt, newWt}]`).
- **Better/lighter fit** per packed layer (`fit: [{layer, layerLabel, alt, altWt, packed,
  packedWt}]`) — fires when the lightest owned alternative changed and is lighter than
  what's packed.
- **Ghosts now in closet** (`ghosts: [name]`) — cleared from the ghost map.

`gearPackSurfaceDriftToasts(drift)` surfaces them via `globalShowToast` (3 detail toasts
max + a summary toast). Both are `window`-exported and called from `ActiveTripView`
(`atRunClosetDriftCheck`).

---

## 8. Exports / bridges

```js
// canonical ESM
export { mountGearPackWidget, unmountGearPackWidget };
// legacy bridges
window.mountGearPackWidget / window.unmountGearPackWidget
window.gearPackCheckClosetDrift / window.gearPackSurfaceDriftToasts
window.WidgetRegistry.register('GearPack', { mount, unmount })
```

External seams used (all `window.*`, guarded):
`globalShowToast`, `globalFinishPacking`, `globalShowAddGearModalWithPrefilledItem`,
`globalShowEditGearModal`, `globalShowPanel`, `mountGearWeightWidget`,
`mountGearCategoryWidget`, `__tdWeatherService`, `GearRepository`, `PluginKeyAvailability`,
`lastApiResult` (global mutable object the widget reads AND writes).

---

## 9. Known structural facts (read before editing)

- Single ~2,500-line file: data access, business logic, HTML rendering, event wiring,
  and ~150 lines of injected `<style>` are all in one module (see AGENTS.md god-file /
  decomposition rules — do not grow it).
- Classic-script style inside an ESM module: `var`/`function` declarations + a final
  `export`. Tests run it via `vm` with ESM stripped.
- Every mutation re-renders the whole card (`slotEl.innerHTML = html`). State lives in
  localStorage/globals, not DOM.
- The widget **reads and writes** `window.lastApiResult.totalList` directly (pack,
  ghost, swap, delete) — shared global coupling with MissionPlanner output.
- All UI strings are hard-coded English; `props.locale` exists but is unused (i18n gap
  vs AGENTS.md EN/ES requirement).
- Header doc-comment at the top is **stale**: it says "Shows ONLY weather-relevant gear
  (Clothing + Sleep + Shelter), NOT the whole closet" — that behavior was removed.

---

## 10. Confirmed issues

> Move items here from the suspected list once verified + fixed or filed. Include a
> one-line repro.

| # | Status | Issue | Notes / repro |
|---|---|---|---|
| 1 | **Fixed** | Non-canonical categories silently dropped (Footwear, Packs, Hydration & Cooking, Shelter & Sleep, no-category items) | Removed the 6-key allowlist; every named item renders, grouped by its own category. Regression tests added. |
| 2 | **Fixed** | Packing a NOT-IN-CLOSET item reordered the list (ghost jumped to the end) | Ghosts now inserted at the start of their category (live + reload merge). |
| 3 | **Fixed** | `gp-sub` caption showed the category ("Clothing · Active Layer") | Sub labels now show the subcategory only. |
| 4 | **Fixed** | Redundant `📥 Pack` span on NOT-IN-CLOSET rows | Removed; row/checkbox still pack, `+ Add to Closet` remains. |
| 5 | **Fixed** | Ghost pack showed a success-styled toast | Now a `warn` toast: "⚠ Packed — not in your closet …". |
| 6 | **Fixed** | Missing-row checkbox felt dead (click hijacked into whole-category pack-all) | Pack-all scoped to `.gp-pack-btn`; checkbox falls through to single-item pack. |
| 7 | **Fixed** | Quick-add input used a bespoke style + no clear button | Now canonical `search-input-canonical` + clear button. |
| 8 | **Fixed** | Demo weather data not flagged | `gp-wx-demo` notice via `PluginKeyAvailability` (canonical demo strategy). |

---

## 11. Suspected issues / open questions

> Verify each, then move to [Confirmed issues](#confirmed-issues). **Add your own
> observations below** — this list is intentionally incomplete.

- I only see CLOTHING  but we have more main categories taht should be shown almost always  (depending on teh plugin etc.)
- 
- [ ] **Weight units mismatch.** `lastApiResult.totalList` from MissionPlanner uses **kg**
      (`{ name: '🎒 Backpack', weight: 0.85 }`), while closet items and tests use **grams**
      (`weight: 450`). `_fmtWt()` treats input as grams → planner items render as
      `1 g` / `0.85 g` instead of `850 g`. **Where does the Active Trip actually feed this
      widget from?** Verify the real data path before assuming a conversion is needed.
- [ ] **Stale header comment** says "Shows ONLY weather-relevant gear" — misleading.
- [ ] **`props.locale` unused** — all strings hard-coded English (violates EN/ES i18n).
- [ ] **`_detectMissingMandatory` only covers Clothing + Sleep + Shelter** — Nutrition,
      Companion, Essentials have no missing-recs. Intended or a gap?
- [ ] **Row order within a category**: missing rows first, then items in `allItems` order.
      Is there a desired sort (packed last? weight? alpha?) that the mockup implies?
- [ ] **Swap of an owned-match rec**: does swapping the *real* closet item's row update the
      closet item or only the pack entry? (Currently `_applySwap` only rewrites `totalList`
      + checklist/worn/ghost — the closet entry itself is untouched.)
- [ ] **Ghost row after unpack** — should the NOT-IN-CLOSET rec row reappear once the ghost
      is unchecked? Currently unpacking deletes the ghost-map entry, and the missing rec
      re-renders if the item is no longer in the pack — verify this is consistent.
- [ ] **`_getAllClosetItems()` demo fallback** (hard-coded demo items when no closet data)
      — quick-add/swap can offer gear the user doesn't own. Acceptable in demo-only mode?
- [ ] **Multiple mounted slots** (dashboard + Active Trip): mobile bar ownership guard
      exists (`_mobileBarOwner`), but verify unmount/mount churn doesn't leak bars.
- [ ] **Confirm bar logic** reads `td_active_trip_confirm_state` but writes it only in the
      `_persistConfirm` fallback; main path calls `globalFinishPacking` — verify the state
      update actually happens in the Active Trip (or the bar reappears).
- [ ] **Inline `onclick` in the demo notice** (`getBadgeClickHandler()` string) — legacy
      inline-handler exception; confirm it's escaped/safe and note it per AGENTS.md.
- [ ] **Accessibility pass** — checkboxes are `role="checkbox"` divs with tabindex (ok),
      but group `✚` and Pack-all are spans with role/aria; confirm focus-visible + 44px
      targets + `aria-expanded` on collapsed groups.
- [ ] **Re-render cost** — every checkbox toggle re-mounts the whole card + side widgets;
      check for focus loss on toggle and scroll jumps.

---

## 12. How to test

- Unit: `node src/views/widgets/GearPackWidget.tests.js` (222 tests, vm-based sandbox).
- Parity: `node scripts/audit-mockup-parity.mjs --mockup gear-pack` (2 pre-existing
  documented drifts: `.qa-result` layout, `.gear-item.checked .info .name` color).
- Build: `npm run build` — verify changes land in `public/js/widgets/GearPackWidget.mjs`.
- Manual: Active Trip → Gear Pack tab; also dashboard Gear Pack slot (context-less mount).
