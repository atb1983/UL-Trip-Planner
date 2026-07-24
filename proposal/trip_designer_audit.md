# Trip Designer — Audit, Use Cases & Test Scenarios

**Date:** 2026-07-24  
**Status:** Draft  
**Scope:** Full audit of `src/views/TripDesignerView.mjs`, `src/views/TripDesignerView.html`, and `proposal/trip_designer_mockup.html`

---

## 1. Executive Summary

Trip Designer is the app's "plan a trip" flow. It mounts into `#shell-canvas` when `shellMode` flips to `designing`. The intended user experience is **"resume your last config — tweak it or go"**, not a blank-slate form. Most fields are pre-filled from prior session data (origin from home location, crew from saved list, start from NOW, duration from last used or 4d default, forecast always live).

The implementation is solid but has UI clutter, duplicated CTAs, placeholder sidebar cards, and gaps in draft persistence and route preview.

---

## 2. Architecture Overview

### 2.1 File Map

| File | Role |
|------|------|
| `src/views/TripDesignerView.mjs` | All logic: templates, state, wiring, inspector refresh, presets, picker panels |
| `src/views/TripDesignerView.html` | Scoped CSS (`:root` tokens → `.tripdesigner-view` overrides), i18n dict |
| `proposal/trip_designer_mockup.html` | Visual reference — 3-column grid, rail, form sections, inspector |
| `src/shell/chrome/RailMounts.mjs` | Left rail: designing-mode tabs (`DESIGNING_TABS`) |

### 2.2 Layout

```
┌─────────┬──────────────────────────────────┬──────────────────┐
│  Rail   │  Canvas (form + sticky CTA)      │  Inspector       │
│  (56px) │  ┌────────────────────────────┐  │  ┌────────────┐ │
│         │  │ Header card                │  │  │ Trip Summary│ │
│  ⬅️ Back│  │ Title + subtitle + trip    │  │  │ (ring +     │ │
│         │  │ preview + ⋯ menu           │  │  │  live rows) │ │
│         │  ├────────────────────────────┤  │  ├────────────┤ │
│         │  │ Quick Presets banner       │  │  │ Map Preview │ │
│         │  │ [Surprise][Custom][...]    │  │  │ (Leaflet)   │ │
│         │  ├────────────────────────────┤  │  └────────────┘ │
│         │  │ Where (pills)              │  │                  │
│         │  │ What (activity grid)       │  │        Conditions Preview          │
│         │  │ Who (crew avatars)         │  │                  │
│         │  │ When (chips + timing)      │  │                  │
│         │ │ Details (collapsed)        │  │                  │
│         │  │ [🚀 CREATE TRIP] sticky    │  │                  │
│         │  └────────────────────────────┘  │                  │
└─────────┴──────────────────────────────────┴──────────────────┘
```

### 2.3 State Model

```js
window.__tripDesignerState = {
  origin, originName, originObj,
  destination, destinationName,
  destinations: [],           // extra stops
  activity, customActivityName, customIntensity, intensity,
  crew,                       // comma-separated IDs
  startDate,                  // ISO datetime-local string
  durationDays,               // number (0.25–14)
  forecastSource,             // 'live' | 'mock'
  tripName, distance,         // optional
  activePreset: null
};
```

State mutations go through `tdSetField()` / `tdSetDuration()` which update state AND refresh the DOM. A `tdStateStore` Proxy fires `onChange` subscribers for debounced inspector refresh.

---

## 3. Bugs & Issues Found

### 3.1 High Priority

| # | Issue | Location | Impact |
|---|-------|----------|--------|
| 1 | **Hero + sticky CREATE TRIP duplication** — two buttons, same handler, same text. Hero button crowds the header. | `TripDesignerView.mjs:68`, `:809-811` | Visual clutter |
| 2 | **Inspector placeholder cards** — Forecast Glance + Est. Carry Weight always show "—" until weather/gear APIs wire up. They're dead weight. | `TripDesignerView.mjs:429-485` | Noise |
| 3 | **Canvas-side Trip Summary duplicates inspector** — when inspector is open, canvas summary hides. When closed, both show the same data. | `TripDesignerView.mjs:541-592`, `:4056-4068` | Redundancy |
| 4 | **No mid-form draft auto-save** — draft only persists on CREATE TRIP click. Refresh mid-form loses everything. | `TripDesignerView.mjs:1919` | Data loss |
| 5 | **Left rail is irrelevant** — Favourites, Gear Closet, Crew in rail duplicate functionality already in the form or inspector. | `RailMounts.mjs:147-153` | ✅ Fixed — rail column collapses to 0 in designing mode; back button lives in canvas header |

We do need to add a back button to teh trip designer hero banner

### 3.2 Medium Priority

| # | Issue | Location | Impact |
|---|-------|----------|--------|
| 6 | **State mutations bypass store** — `tdSetField` writes `state.origin = val` directly instead of through `tdStateStore`. Proxy `onChange` may miss some updates. | Throughout | Potential desync |
| 7 | **Canvas summary visibility desync** — if inspector is closed programmatically (mode switch) without `tdInspectorClose`, canvas summary stays hidden. | `TripDesignerView.mjs:4184-4188` | Missing UI |
| 8 | **Leaflet map leak on rapid remount** — `_leafletMap` cache on container may point to destroyed instance after quick mount/unmount. | `TripDesignerView.mjs:4888-4928` | Memory leak |
| 9 | **Haversine distance fails for place names** — only works when origin AND destination are raw coordinates. Falls back to 0 if either is a place name. | `TripDesignerView.mjs:4532-4577` | Wrong distance |
| 10 | **Timing panel overlay bug (fixed)** — `#td-timing-panel` lacked `hidden` attribute, causing right-side gradient artifact. Fixed in previous edit. | `TripDesignerView.mjs:311` | Fixed |

### 3.3 Low Priority

| # | Issue | Location | Impact |
|---|-------|----------|--------|
| 11 | **`tdOpenTimingPanel` doesn't reset `aria-pressed` on start chips** — opening the timing panel via CUSTOM doesn't clear other chip states. | `TripDesignerView.mjs:3215-3226` | Minor a11y |
| 12 | **`tdApplyPreset` doesn't pre-fill destination** — presets set origin but leave destination empty unless explicitly provided. | `TripDesignerView.mjs:4952-4989` | Minor UX |

---

## 4. UX / Info Density Assessment

### 4.1 What Works
- **Sticky bottom CTA** — always visible, good pattern
- **Quick presets** — Surprise Me + Custom + suggested chips cover fast and guided paths
- **When section chips** — NOW/TODAY/TOMORROW/+2d/CUSTOM is the strongest part of the form
- **Readiness ring** — conic-gradient progress indicator gives clear "how ready am I" feedback
- **Auto-detect origin** — fills from home location automatically
- **Crew avatars** — visual, tappable, shows who's going
- **Collapsible sections** — lets power users hide What/Who if presets handle them

### 4.2 What Hurts
- **Header density** — title + subtitle + trip preview + 5 quick-action buttons + CREATE TRIP in one row
- **4 sidebar cards is too many** — Trip Summary + Map Preview + Forecast + Weight cramp a 420px column
- **No visual hierarchy between "tweak this" and "must fill"** — all sections look equally weighted

---

## 5. Recommendations

### 5.1 Remove / Simplify

| Element | Action | Rationale |
|---------|--------|-----------|
| Hero CREATE TRIP button | **Remove** — keep sticky only | Eliminates duplication, simplifies header |
| Forecast Glance inspector card | **Remove** | Always shows "—" until weather API wires |
| Est. Carry Weight inspector card | **Remove** | Always shows "—" until gear closet populates |
| Canvas-side Trip Summary card | **Remove** (or hide when inspector open) | Redundant with inspector Trip Summary |
| Left rail (designing mode) | **Strip to Back only** | Favourites/Gear/Crew are accessible elsewhere |
| Quick-presets banner | **Collapse by default** for returning users | Saves vertical space; presets are a shortcut, not the primary flow |

### 5.2 Add / Improve

| Element | Action | Rationale |
|---------|--------|-----------|
| Mid-form auto-save | **Add debounced save** (1s after last change) | Prevents data loss on refresh |
| Draft pill auto-show | **Show pill on auto-save**, not just on CREATE TRIP | Reinforces "you're safe" feeling |
| Route preview on Map Preview | **Show dashed route line** when both origin and destination are set | Visual feedback even with placeholder data |
| Trip Summary location names | **Prefer `originName`/`destinationName` over raw coords** | Human-readable > "38.12, -122.34" |
| Summary row tap feedback | **Highlight + scroll + expand** linked form section | Confirms the tap worked |
| Inspector close on mode switch | **Always restore canvas summary** | Prevents hidden-card desync |

### 5.3 Keep As-Is

| Element | Rationale |
|---------|-----------|
| 5 form sections (Where/What/Who/When/Details) | Structure matches mockup, works well |
| Sticky bottom CTA | Always visible, good UX |
| Readiness ring | Clear progress indicator |
| Crew avatar toggles | Intuitive, visual |
| When chips + timing panel | Fast, covers most cases |
| Auto-detect origin | Saves user keystrokes |

---

## 6. Use Cases

### UC-1: First-Time User (no draft, no history)

**Preconditions:** User has never visited Trip Designer. No `td_shell_designer_draft` in localStorage. No trip history. No home location set.

**Expected flow:**
1. Mount Trip Designer.
2. State seeds defaults: origin = prompt for GPS / empty, activity = 'hike', crew = [Alex], start = NOW, duration = 4d, forecast = 'live'.
3. All 5 form sections expand (Custom preset active).
4. Progress ring shows 0/5, label says "Get started".
5. CREATE TRIP button is `aria-disabled="true"`.
6. User fills origin → selects activity → confirms crew → adjusts start/duration → taps CREATE TRIP.
7. Draft saves to localStorage. Toast: "Trip created! ..."
8. Mode flips to `deployed`.

**Edge cases:**
- GPS denied → fallback to map picker or manual entry
- User closes picker without selecting → origin stays empty, CREATE TRIP stays disabled
- User taps CREATE TRIP with missing fields → button is disabled, can't click

### UC-2: Returning User (draft exists, pre-filled form)

**Preconditions:** `td_shell_designer_draft` exists from previous session. User has trip history. Home location is set.

**Expected flow:**
1. Mount Trip Designer.
2. Draft hydrates state via `tdStateStore.batch(_draft)`.
3. Origin pre-filled with home location name (or coords if no reverse-geocode yet).
4. Activity pre-filled from draft.
5. Crew pre-filled from draft (or `crew_explorers_list`).
6. Start/duration pre-filled from draft.
7. Progress ring shows current completion (e.g. 4/5).
8. If all required fields complete, CREATE TRIP is enabled immediately.
9. User tweaks one field (e.g. changes duration) → draft auto-saves after 1s debounce.
10. User taps CREATE TRIP → draft re-saves, toast, mode flip.

**Edge cases:**
- Draft has `activity: 'custom'` → Custom pack panel opens, name/ intensity restored
- Draft has `destinations: []` → no extra pills shown
- Draft origin is raw coords → reverse-geocode async, display name updates when RPC resolves

### UC-3: User Opens Preset (e.g. "Weekend")

**Preconditions:** User is on Trip Designer, form may be empty or partially filled.

**Expected flow:**
1. User taps "Weekend" preset chip.
2. All presets deactivate, Weekend activates.
3. Form fills: origin = home or Yosemite Valley, destination = Trailhead Vista, activity = hike, duration = 2d, crew = alex, distance = 8, tripName = "Weekend Escape".
4. If user has trip history, top activity overrides preset activity.
5. If user has saved crew, top crew overrides preset crew.
6. All 4 form sections collapse (Where/What/Who/When).t
the 4 form section are dynamic, they could be hidden if a plugin associated with it is disabled
7. Canvas grid switches to `preset-active` mode (forms column collapses to 0, side panel spans full width).
8. Trip Summary + Map Preview + Environment Preview 
9. CREATE TRIP sticky button remains visible at bottom.
10. User taps "Custom" to go back to full form → sections expand, grid reverts.

**Edge cases:**
- User has no home location → preset uses hardcoded default origin
- User taps another preset while one is active → first deactivates, second activates
- User taps "Surprise Me" → modal opens with mood options → Generate fills form same as preset

### UC-4: User Changes Origin → Map Preview Updates

**Preconditions:** Map Preview card is visible (canvas-side or inspector).

**Expected flow:**
1. User taps origin pill.
2. Location picker opens.
3. User selects "My Location" → GPS → reverse-geocode → "Mt Whitney, CA".
4. `tdSetField` updates state + origin pill text + hidden input.
5. `tdRefreshCanvasMapPreview` fires (debounced):
   - Pill text changes from "⏳ Set origin" to "📍 Mt Whitney, CA"
   - Map pin becomes visible
   - Map hint updates to "Mt Whitney, CA"
6. If origin is coordinates, Leaflet map initializes with marker.
7. If origin is a place name (no coords), map shows "No origin" until coords available.

**Edge cases:**
- User clears origin → map pin hides, pill reverts to "⏳ Set origin"
- User sets origin to coords → map shows pin at exact lat/lon
- User changes origin while inspector is open → both canvas and inspector maps update

### UC-5: User Adds Destination → Route Preview

**Preconditions:** Origin is set. Map Preview card is visible.

**Expected flow:**
1. User taps "+ Add Destination" or taps destination pill.
2. Location picker opens for destination.
3. User selects "Lone Pine, CA".
4. `tdSetField` updates state + destination pill.
5. Map Preview updates:
   - Origin pin (blue) and destination pin (red) both visible
   - Dashed route line drawn between them (placeholder straight line or arc)
   - Distance text updates (Haversine or "—" if names can't be resolved)
6. Trip Summary destination row flips from "Optional" → "Lone Pine, CA".

**Edge cases:**
- User removes destination → route line disappears, destination row reverts to "Optional"
- User adds 3+ destinations → route shows multi-stop line (origin → dest1 → dest2 → ...)
- Origin and destination are the same → route line collapses, distance shows 0

### UC-6: User Taps Trip Summary Row → Form Expands

**Preconditions:** Form section is collapsed. Trip Summary card is visible.

**Expected flow:**
1. User taps "Origin" row in Trip Summary.
2. `tdWireSummaryRowClicks` handler fires:
   - Maps field → section ID (origin → `td-sec-where`)
   - Removes `.collapsed` from Where section.
   - Calls `scrollIntoView({ behavior: 'smooth' })`.
   - Adds `.td-section-flash` class (1300ms highlight).
3. Where section scrolls into view and flashes.

**Edge cases:**
- Section is already expanded → no-op (no double-expand)
- User taps multiple rows rapidly → each scrolls its section into view
- Inspector-side Trip Summary rows → same behavior (wired separately)

### UC-7: User Changes Start Date → Daylight + Summary Update

**Preconditions:** Start date is set. Environment Preview card is visible.

**Expected flow:**
1. User taps "CUSTOM" start chip.
2. Timing panel opens.
3. User picks date + time in datetime-local input.
4. `tdSyncPanelFromState` updates panel values.
5. `tdRefreshDaylight` computes sunrise/sunset/daylight hours.
6. `tdRefreshWhenSummary` updates start text + relative text ("starts in 3 days").
7. `tdRefreshEnvironmentPreview` updates sunrise/sunset/daylight/avg temp/wind.
8. Trip Summary start row flips to the new date.
9. Progress ring + completion chips update.

**Edge cases:**
- User picks past date → clamped to now + 5min minimum
- User clears date → start reverts to NOW chip, summary shows "—"
- User opens timing panel via CUSTOM, then switches to NOW chip → panel closes, start resets

### UC-8: User Changes Activity → Weight Estimate Updates

**Preconditions:** Activity is selected. Est. Carry Weight card is visible (if not removed).

**Expected flow:**
1. User taps "Hike" activity option.
2. `tdSetField` updates `state.activity = 'hike'`, `state.intensity = 'mod'`.
3. `tdRefreshCompletion` updates completion chips.
4. `tdScheduleInspectorRefresh` fires debounced:
   - `tdInspRefreshWeight` calls `tdEstimateWeight('hike', 4d, crew=alex)` → ~5 + 3.2 = 8.2kg
   - Weight card shows "~8.2 kg" + "Estimated from trip profile. Refining with your gear closet…"
5. Async fetch from `GearRepository.getMasterGearValues()` fires.
6. If gear exists: weight updates to real value, text changes to "From your saved gear closet (12 items)…"
7. If no gear: stays at heuristic estimate.

**Edge cases:**
- User switches to Custom activity → weight uses custom intensity
- User changes crew to 'team' → weight multiplier x1.6
- User changes duration to 0.5d → weight decreases
- Gear fetch fails → falls back to estimate silently

### UC-9: User Adds Crew Member → Panel + Summary Update

**Preconditions:** Who section is visible. Crew pack panel is wired.

**Expected flow:**
1. User taps "+" avatar in Who section.
2. Crew pack panel opens (backdrop + slide-in).
3. User types "Maya", selects weight 65kg, picks 🧗 emoji.
4. User taps "Add Member".
5. New member saves to `crew_explorers_list` in localStorage.
6. Panel closes.
7. `tdRenderCrewMembers` re-renders avatars: Alex, Sam, Maya (all selected by default).
8. Who badge updates to "✓ 3 selected".
9. Trip Summary crew row shows "Alex, Sam, Maya".

**Edge cases:**
- User cancels panel → no new member, panel closes
- User adds member with empty name → defaults to "Explorer"
- User adds duplicate name → allowed (no dedup)
- User taps existing avatar to deselect → crew state removes from comma list

### UC-10: User Resets Form (2-Step Confirm)

**Preconditions:** Form has data. User taps ⋯ menu → Clear all.

**Expected flow:**
1. Reset button enters confirm mode:
   - Button text changes to "⚠ Click again to confirm"
   - Button gets amber border (`confirm-mode` class)
   - Cancel link appears next to button
2. 4-second timer starts.
3. User taps again within 4s:
   - `resetDraft()` fires: clears state, clears localStorage draft, resets inputs to defaults, re-applies Custom preset, refreshes completion/inspector/canvas summary.
   - Button reverts to normal "↺ Reset" text.
   - Toast: "Form cleared".
4. User does NOT tap again:
   - Timer expires → button reverts to normal state.
   - Cancel link disappears.

**Edge cases:**
- User navigates away mid-confirm → `isConnected` guard prevents mutation on detached node
- User taps cancel link → timer clears, button reverts immediately
- User taps Clear all while already in confirm mode → treated as second tap, fires reset

---

## 7. First-Time vs Returning User — Detailed Comparison

| Aspect | First-Time | Returning |
|--------|-----------|-----------|
| Draft in localStorage | ❌ No | ✅ Yes |
| Trip history | ❌ No | ✅ Yes |
| Home location | ❌ No (GPS prompt) | ✅ Yes |
| Origin pre-fill | GPS or empty | Home location name |
| Activity pre-fill | 'hike' (default) | Last used activity |
| Crew pre-fill | [Alex] (default) | Last used crew list |
| Start pre-fill | NOW | Last used start date |
| Duration pre-fill | 4d | Last used duration |
| Forecast source | 'live' | 'live' |
| Form sections | All expanded | Collapsed if preset active |
| Preset banner | Visible, Custom active | Restores last selected preset |
| Progress ring | 0/5 "Get started" | N/5 based on draft |
| CREATE TRIP | Disabled until all filled | Enabled if draft was complete |
| Side panel | Shows empty states | Shows pre-filled data |

---

## 8. Test Scenarios Matrix

### 8.1 Mount / Unmount

| # | Scenario | Expected |
|---|----------|----------|
| M-1 | Mount with no draft | Defaults seed, all sections expand, progress 0/5 |
| M-2 | Mount with valid draft | State hydrates, fields pre-fill, progress reflects draft |
| M-3 | Mount with corrupt draft JSON | Corrupt draft ignored, defaults seed, toast "Failed to load draft" |
| M-4 | Mount with draft missing required fields | Partial pre-fill, progress reflects available fields |
| M-5 | Unmount while inspector open | Inspector closes, canvas clears, state store resets |
| M-6 | Rapid mount → unmount → mount | No stale state, Leaflet maps destroy/reinit cleanly |
| M-7 | Mount while plugins disable What/Who | Sections hidden, state seeds 'hike'/'solo', required fields adjust |

### 8.2 State & Persistence

| # | Scenario | Expected |
|---|----------|----------|
| S-1 | Change origin → refresh | Origin persists in state + localStorage draft |
| S-2 | Change destination → refresh | Destination persists |
| S-3 | Change activity → refresh | Activity + intensity persist |
| S-4 | Change crew (toggle avatar) → refresh | Crew comma-list persists |
| S-5 | Change start date → refresh | ISO string persists |
| S-6 | Change duration → refresh | Number persists |
| S-7 | Change trip name → refresh | Name persists |
| S-8 | Change distance → refresh | Number persists |
| S-9 | Auto-save debounce fires | Draft written to localStorage within 1s of last change |
| S-10 | CREATE TRIP → refresh | Draft saved, toast shown, mode flips to deployed |
| S-11 | Load draft with custom activity | Custom pack opens, name/ intensity restored |
| S-12 | Load draft with extra destinations | Extra pills render with correct labels |

### 8.3 Form Interactions

| # | Scenario | Expected |
|---|----------|----------|
| F-1 | Tap origin pill → pick GPS → denied | Map picker fallback opens |
| F-2 | Tap origin pill → type coords → submit | Reverse-geocode async, display name updates |
| F-3 | Tap origin pill → type place name → submit | Name stored as-is |
| F-4 | Tap destination pill → pick location | Destination updates, route preview appears |
| F-5 | Tap "+ Add Destination" | New empty pill appears, `state.destinations` grows |
| F-6 | Tap remove on extra destination | Pill removed, array shrinks, remaining pills renumber |
| F-7 | Tap activity option | aria-checked updates, intensity derives, completion refreshes |
| F-8 | Tap Custom activity | Custom pack panel opens |
| F-9 | Save custom activity | Panel closes, inline pack shows, name/ intensity persist |
| F-10 | Tap crew avatar | Toggles selected, state updates, badge refreshes |
| F-11 | Tap "+" crew avatar | Crew pack panel opens |
| F-12 | Save new crew member | Panel closes, avatar appears, selected by default |
| F-13 | Tap start chip (NOW) | Start set to now + 5min, summary updates |
| F-14 | Tap start chip (CUSTOM) | Timing panel opens |
| F-15 | Change timing panel date | Summary + daylight + environment preview update |
| F-16 | Tap duration chip (Weekend) | Duration set to 2d, slider moves, label updates |
| F-17 | Drag duration slider | Duration updates continuously, summary refreshes |
| F-18 | Change trip name input | State updates, auto-generate suppressed if user typed |
| F-19 | Change distance slider | Distance updates, label updates (Short trip/Day hike/etc) |
| F-20 | Collapse section header | Section collapses, chevron rotates, state persists |
| F-21 | Expand collapsed section | Section expands, content visible |

### 8.4 Inspector / Side Panel

| # | Scenario | Expected |
|---|----------|----------|
| I-1 | Inspector open, change origin | Canvas summary hides, inspector summary updates |
| I-2 | Inspector closed, change origin | Canvas summary shows, updates live |
| I-3 | Close inspector via mode switch | Canvas summary reappears |
| I-4 | Origin set to coords → Leaflet map | Map initializes, marker placed |
| I-5 | Origin changed to new coords | Map pans, marker moves |
| I-6 | Origin cleared | Map pin hides, hint shows "Set an origin" |
| I-7 | Forecast source = live | Fake forecast shows immediately, real fetch replaces it |
| I-8 | Forecast source = mock | Mock forecast shows, no real fetch |
| I-9 | Activity changes → weight card | Heuristic weight updates, async gear fetch fires |
| I-10 | Crew changes → weight card | Weight multiplier adjusts |

### 8.5 Presets & Suggestions

| # | Scenario | Expected |
|---|----------|----------|
| P-1 | Tap "Weekend" preset | Form fills, sections collapse, grid goes preset-active |
| P-2 | Tap "Custom" preset | Sections expand, grid reverts, form unchanged |
| P-3 | Tap "Surprise Me" | Modal opens |
| P-4 | Select mood + Generate in modal | Form fills, modal closes, toast shown |
| P-5 | Suggested chip matches user's top activity | That chip appears first in suggested row |
| P-6 | No trip history | Suggested chips in default order |
| P-7 | Tap preset while another is active | First deactivates, second activates |
| P-8 | Preset restores from last session | Preset chip has `.td-preset-restored` class, sections collapse |

### 8.6 Navigation & Rail

| # | Scenario | Expected |
|---|----------|----------|
| N-1 | Tap rail "Back to Dashboard" | Mode flips to dashboard, canvas remounts |
| N-2 | Tap rail "Favourites" (designing mode) | Favourites panel opens in inspector |
| N-3 | Tap rail "Gear Closet" (designing mode) | Gear optimizer panel opens in inspector |
| N-4 | Tap rail "Crew" (designing mode) | Crew panel opens in inspector |
| N-5 | Back button in header | Mode flips to dashboard, inspector closes |

### 8.7 Edge Cases & Error States

| # | Scenario | Expected |
|---|----------|----------|
| E-1 | localStorage quota exceeded on save | Silent catch, toast "Failed to save preset" |
| E-2 | GPS unavailable | Falls back to map picker |
| E-3 | Reverse geocode RPC fails | Coords stored as "lat, lon" display |
| E-4 | Weather provider not loaded | `__tdWeatherService` stays null, forecast shows "—" |
| E-5 | GearRepository not available | Weight stays at heuristic, no async fetch |
| E-6 | Leaflet not loaded | Map card shows placeholder, no error |
| E-7 | User refreshes mid-form with no auto-save | Form resets to defaults (current behavior — **gap**) |
| E-8 | User sets origin = destination | Route line collapses, distance = 0 |
| E-9 | User sets start date in the past | Clamped to now + 5min |
| E-10 | User opens timing panel, switches to NOW chip | Panel closes, start resets |

---

## 9. Data Flow Diagrams

### 9.1 Field Change → UI Update

```
User taps activity option
  → tdWireWhat handler
    → tdSetField(canvasEl, 'activity', 'hike')
      → state.activity = 'hike'
      → tdRenderLocationPills (if origin/dest changed)
      → tdRefreshCompletion (chips + badges + progress)
      → tdScheduleInspectorRefresh (250ms debounce)
        → tdRefreshCanvasSummary
        → tdRefreshTripPreview
        → tdRefreshInspector (if inspector mounted)
          → tdRefreshTripSummary (inspector-side)
          → tdRefreshCanvasMapPreview
          → tdRefreshEnvironmentPreview
```

### 9.2 Draft Save Flow

```
User taps CREATE TRIP
  → createHandler
    → tdAllRequiredComplete(state) guard
    → draft object assembled from state
    → localStorage.setItem(DESIGNER_DRAFT_KEY, JSON.stringify(draft))
    → window.__tdDraftJustSaved = true
    → tdRefreshDraftPill(canvasEl)  // shows pill for 3.5s
    → globalShowToast('Trip created! ...')
    → globalShellMode.set('deployed')
```

### 9.3 Draft Restore Flow

```
globalMountTripDesignerView(canvasEl)
  → tdGetState() (reads window.__tripDesignerState)
  → localStorage.getItem(DESIGNER_DRAFT_KEY)
  → JSON.parse(draft)
  → tdStateStore.batch(draft)  // hydrates state + fires onChange
  → tdAutoDetectOrigin(canvasEl)  // if still empty
  → tdSetField for origin, activity, etc.
  → tdRenderCrewMembers(canvasEl)
  → tdSetDuration(canvasEl, draft.durationDays)
  → tdRefreshCompletion(canvasEl, state)
  → tdScheduleInspectorRefresh(canvasEl)
```

---

## 10. Outstanding Questions

1. **Should the left rail be removed entirely or replaced with the mockup's roadmap-style stepper?** The mockup shows a numbered step rail (1.What → 2.Where → 3.Who → 4.When → 5.Conditions) with completed/active/incomplete states. This is more useful than the current flat icon rail but requires more implementation.

2. **Should the canvas-side Trip Summary card be removed when the inspector is open, or removed entirely?** Currently it hides when inspector opens. If we slim the inspector to 2 cards, the duplication is less painful but still present.

3. **Should auto-save include a visual indicator beyond the draft pill?** The pill shows for 3.5s after save. For mid-form auto-save, should it show briefly or stay persistent?

4. **Route preview: straight line or curved arc?** For a preview, a simple straight line between origin and destination is fine. A curved arc (great circle) would be nicer but requires more math.

5. **What happens when user taps CREATE TRIP with incomplete fields?** Currently the button is disabled. Should we show inline validation errors instead, or keep the disabled-gate approach?

---

## 11. Implementation Priority

### Sprint 1 (Quick Wins — 1-2 hours)
- [ ] Remove hero CREATE TRIP button (keep sticky only)
- [ ] Remove Forecast Glance + Est. Carry Weight from inspector
- [ ] Remove canvas-side Trip Summary card (or keep hidden when inspector open)
- [ ] Strip designing-mode rail to just Back button

### Sprint 2 (Medium — 2-4 hours)
- [ ] Add debounced mid-form auto-save (1s after last change)
- [ ] Show draft pill automatically on auto-save (not just on CREATE TRIP)
- [ ] Fix Haversine distance to resolve place names via reverse-geocode
- [ ] Add route preview line on Map Preview when both endpoints set

### Sprint 3 (Polish — 4-8 hours)
- [ ] Replace flat rail with mockup-style roadmap stepper (optional)
- [ ] Add `tdStateStore` write-through for all state mutations
- [ ] Fix Leaflet map cache on rapid remount
- [ ] Add section flash + scroll on Trip Summary row tap (verify it works)
- [ ] Ensure Trip Summary shows location names, not coords

---

---

## Completed Fixes (2026-07-24)

| Item | Description | Status |
|---|---|---|
| B5 | Left rail removed in designing mode — `DESIGNING_TABS` emptied, rail column collapses to 0 via CSS. Back button lives in the Trip Designer canvas header. | ✅ Fixed |
| B10 | Timing panel overlay bug — `#td-timing-panel` lacked `hidden` attribute, causing right-side gradient artifact | ✅ Fixed |
| Picker panel shadow | `.td-picker-panel` had `box-shadow` in its closed state, causing a 20–30px black gradient strip along the right edge when toggling `display` in dev tools. Moved shadow to `.td-picker-panel.open` only; removed from closed-state overrides. | ✅ Fixed |

---

*End of document.*