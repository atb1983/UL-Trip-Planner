# Reactive Data Store & Badge System — Proposed Architecture

**Date:** 2026-07-28
**Status:** Proposal

---

## 1. Problem Statement

Badge-like counters exist in 3 surfaces across the app, each with its own update mechanism:

| Surface | Examples | Current update mechanism | Problem |
|---|---|---|---|
| **Sidebar rail tabs** | Favourites (⭐), Gear (🎒), Crew (👥), Stats (🏆) | `BADGE_SOURCES` + `refreshAllBadges()` + panel-level `_updateXBadge()` calls | Two-tier system. 3 panels manually call `globalUpdateSidebarBadge()`. Easy to miss for new panels. |
| **Topbar** | Notification bell counter, location badge, mode badge | `globalUpdateNotificationBadge()` in `ChromeMounts.mjs` + direct DOM manipulation | Hardcoded logic. Notification count comes from an external system, not a shared store. |
| **Widgets** | Insights high/medium counts, skyline event count, map stats | `setBind(slotEl, id, value)` with `data-bind` attributes | Widget-specific — each widget manages its own data fetching on mount. No cross-widget reactivity. |

**Root cause:** There is no single reactive data store that all consumers read from. Instead:
- Panels read from `appDataStore` (for favourites), `localStorage` (for crew), `AchievementsService` (for stats), `NotificationCenter` (for notifications)
- Each consumer has its own update path: global function, DOM manipulation, or `setBind()`
- Data mutations don't automatically propagate to all interested consumers

---

## 2. Two Patterns: Badge Count vs. Full Data Sync

Before diving into the architecture, it's important to distinguish two related but separate patterns:

| Pattern | What it does | Store holds | Example | Complexity |
|---|---|---|---|---|
| **Badge count** | Updates a small number on a tab or icon | Just a `Number` | "Crew badge shows 4" | **Low** — DOM text update only, no re-render needed |
| **Full data sync** | Refreshes actual data in another view (table, grid, card) | The full data `Array` | "Add a crew member in the edit form → the crew grid in another panel re-renders with the new data" | **Medium** — requires the subscribing consumer to re-render its entire content, manage loading states, avoid flicker, handle unsubscribe |

### Concrete example: adding a crew member

**Badge-only approach:**
```
User adds crew member → CrewPanel saves → store.notify('crew')
                                              ↓
                                       BADGE_SOURCES['crew']()
                                       returns new count (5)
                                              ↓
                                       Sidebar badge updates: "5"
```

**Full data sync approach:**
```
User adds crew member → CrewPanel saves → store.notify('crew')
                                              ↓
                              appDataStore.getCrewMembers()
                              returns updated array (5 members)
                                              ↓
                         CrewPanel refreshes its grid view
                         Any other panel showing crew data also refreshes
```

### Which to use when

| Scenario | Pattern | Why |
|---|---|---|
| Sidebar tab shows count | Badge count | Just a number on a small pill |
| Topbar notification bell shows count | Badge count | Just a number on a small pill |
| "Add crew member, crew badge updates" | Badge count | Consumer only needs the number |
| "Add crew member, another panel's crew table refreshes" | Full data sync | Consumer needs the actual data array |
| "Favourite a place in Discovery, Favourites widget updates" | Full data sync | Widget needs the actual favourites array |

### Recommendation

**Phase 1 & 2 focus on badge counts.** The store holds just numbers for crew count, achievement count, notification count. This is the quick win.

**Phase 3 (or a follow-up) extends to full data sync.** The store already supports arrays (favourites, gear list), so this is a natural extension. The subscribe/notify API is identical — only the stored data type changes.

The proposal below covers both patterns. Sections 3–5 focus on badge counts. Section 6 introduces the full data sync pattern for widgets and cross-panel data, and Section 7 explains how to extend it further.

---

## 3. Proposed Architecture

The solution has two layers:

1. **Data layer:** Extend `appDataStore` to be a general-purpose reactive store for all app-level counter data
2. **Consumer layer:** Each badge surface subscribes to the store events it cares about

```
┌──────────────────────────────────────────────────────────────────┐
│                        appDataStore                               │
│                                                                   │
│  State buckets:                                                   │
│    favourites[] ← FavoritePlacesRepository / localStorage         │
│    gearList[]   ← GearRepository / localStorage                   │
│    crewCount    ← CrewPanel / localStorage                        │
│    achievements ← AchievementsService                             │
│    notifications ← NotificationCenter                             │
│                                                                   │
│  notify(key) → AppEventBus.emit(key + ':changed')                 │
└──────────────────────────┬───────────────────────────────────────┘
                           │
          ┌────────────────┼────────────────┐
          │                │                │
          ▼                ▼                ▼
┌─────────────────┐ ┌──────────────┐ ┌──────────────┐
│  Sidebar Badges  │ │  Topbar      │ │  Widgets     │
│  (RailMounts)    │ │  (Chrome)    │ │  (Widgets)   │
│                  │ │              │ │              │
│  Subscribes to:  │ │ Subscribes   │ │ Subscribes   │
│  favourites:chgd │ │ to:          │ │ to:          │
│  gear:changed    │ │ notification │ │ data they    │
│  crew:changed    │ │ :changed     │ │ need on      │
│  achievements:   │ │ location:    │ │ mount        │
│    changed       │ │   changed    │ │              │
│                  │ │              │ │              │
│  → refreshAll    │ │ → updateNotif│ │ → setBind()  │
│    Badges()      │ │   Badge()    │ │   refresh()  │
└─────────────────┘ └──────────────┘ └──────────────┘
```

### Key insight

Instead of **each consumer** calling its own update function when data changes, the **store emits events** when data changes. Each consumer subscribes to the events it cares about and updates itself.

**This means:**
- Panels/widgets **never need to know about badges**. They just save data to the store.
- Badges **always reflect the source of truth**.
- New badge surfaces **subscribe to existing events** — no code changes in the data producers.
- Everything flows through the already-existing `AppEventBus`.

---

## 4. Extending `appDataStore` — Unified Reactive Store

### 4.1 Current state

```js
appDataStore = {
  preloadAppData(),        // async — fetches favourites
  getFavourites(),         // sync — returns cached favourites[]
  subscribe(fn),           // register callback (no key filtering)
  refresh(),               // invalidate + reload favourites
}
```

### 4.2 Proposed internal state

```js
var _state = {
  // Full data arrays (support full data sync):
  favourites:      null,   // [] or null (not loaded)
  gearList:        null,   // [] or null

  // Count-only values (support badge counts):
  crewCount:       null,   // Number or null
  achievements:    null,   // Number or null
  notifications:   null,   // Number or null
};

// Per-key subscriber buckets — maps key → [callback]
var _subscribers = {};
```

**Why the split?** Favourites and gear already have data arrays that multiple components read. Crew, achievements, and notifications have no current need for full data arrays—consumers only need the count.

### 4.3 API additions

```js
// ── Typed getters ──────────────────────────────────────────
getFavourites()         → Array   // existing, unchanged
getGearList()           → Array   // new — lazy-loads from GearRepository / localStorage
getCrewCount()          → Number  // new — lazy-loads from localStorage / API
getAchievementsEarned() → Number  // new — lazy-loads from AchievementsService
getNotificationCount()  → Number  // new — lazy-loads from NotificationCenter

// ── Generic subscribe (keyed) ──────────────────────────────
subscribe(key, callback)  → unsubscribe fn
  // key: 'favourites' | 'gear' | 'crew' | 'achievements' | 'notifications' | 'all'
  // callback: function() — called when data for that key changes
  // Returns: function unsubscribe()
  //
  // Backwards compat: subscribe(fn) with no key keeps working
  // (registers for ALL changes)

// ── Generic notify ─────────────────────────────────────────
notify(key)
  // 1. Calls all key-specific subscribers
  // 2. Calls all 'all'-key subscribers (backwards compat)
  // 3. Emits via AppEventBus: AppEventBus.emit(key + ':changed')

// ── Refresh ops ────────────────────────────────────────────
refresh(key)
  // Invalidates cache for that key and triggers async reload
  // notify(key) is called automatically on load completion
```

### 4.4 Backwards compatibility

The current `subscribe(fn)` (single function, no key) maps to `subscribe('all', fn)` internally. So existing callers keep working without changes.

```js
// Old signature — still works:
appDataStore.subscribe(function () { panel.refresh(); });

// New signature — keyed:
appDataStore.subscribe('crew', function () { crewPanel.refresh(); });
```

---

## 5. Surface 1: Sidebar Rail Badges (Badge Count Pattern)

### 5.1 Current mechanism

- `BADGE_SOURCES` object maps tab IDs → functions that return counts
- `refreshAllBadges()` iterates all sources and updates DOM
- Called on shell mode change + manual panel-level calls

### 5.2 New mechanism

Subscribe to store events in `globalMountRail()`:

```js
if (typeof window !== 'undefined' && window.globalAppEventBus) {
  var BADGE_EVENTS = [
    'favourites:changed', 'gear:changed',
    'crew:changed', 'achievements:changed',
  ];
  for (var i = 0; i < BADGE_EVENTS.length; i++) {
    (function (evt) {
      window.globalAppEventBus.on(evt, function () {
        setTimeout(refreshAllBadges, 0);
      });
    })(BADGE_EVENTS[i]);
  }
}
```

### 5.3 Simplified BADGE_SOURCES

```js
const BADGE_SOURCES = {
  'favourites':     () => safeLen(appDataStore?.getFavourites?.()),
  'gear':           () => safeLen(appDataStore?.getGearList?.()),
  'gear-closet':    () => safeLen(appDataStore?.getGearList?.()),
  'discovery':      () => safeLen(appDataStore?.getFavourites?.()),
  'gear-optimizer': () => safeLen(appDataStore?.getGearList?.()),
  'crew':           () => appDataStore?.getCrewCount?.() ?? 0,
  'stats':          () => appDataStore?.getAchievementsEarned?.() ?? 0,
};

function safeLen(arr) { return Array.isArray(arr) ? arr.length : 0; }
```

### 5.4 Panel changes

All manual `_updateCrewBadge()`, `_updateGearBadge()`, and `globalUpdateSidebarBadge()` calls are removed. Panels just call `appDataStore.notify(key)` at their mutation points:

| Panel | Old | New |
|---|---|---|
| `CrewPanel.mjs` | `_updateCrewBadge()` → `globalUpdateSidebarBadge('crew', n)` | `appDataStore.notify('crew')` |
| `DiscoveryPanel.mjs` | `globalUpdateSidebarBadge('discovery', n)` in mount() | `appDataStore.notify('favourites')` after save/unsave |
| `GearOptimizerPanel.mjs` | `_updateGearBadge()` → `globalUpdateSidebarBadge('gear-optimizer', n)` | `appDataStore.notify('gear')` after mutations |

---

## 6. Surface 2: Topbar Notification Counter (Badge Count Pattern)

### 6.1 Current mechanism

- `globalUpdateNotificationBadge(count, optPrevCount)` in `ChromeMounts.mjs`
- Updates `#topbar-notif-counter` DOM element
- Triggered by `NotificationCenter` system (event polling or push)
- Handles bell shake animation, badge pulse, zero-threshold hiding

### 6.2 New mechanism

The notification counter reads from the store instead of receiving a direct function call:

```js
// In globalMountTopbar (or similar):
appDataStore.subscribe('notifications', function () {
  var count = appDataStore.getNotificationCount();
  globalUpdateNotificationBadge(count);
});
```

This means:
- `NotificationCenter` no longer calls `globalUpdateNotificationBadge()` directly
- Instead it calls `appDataStore.notify('notifications')`
- The topbar badge updates automatically
- Any other surface that wants to show notification counts gets them for free

### 6.3 Migration

**Before (NotificationCenter):**
```js
globalUpdateNotificationBadge(pendingCount);
```

**After (NotificationCenter):**
```js
appDataStore.notify('notifications');
// The store's getNotificationCount() reads from NotificationCenter internally
```

---

## 7. Surface 3: Widgets + Cross-Panel Data Sync (Full Data Sync Pattern)

### 7.1 Current mechanism

Each widget reads data on mount and displays counts via `setBind()`:

```js
// In a widget mount function:
var data = fetchSomeData();
setBind(slotEl, 'at-insp-high-count', data.highCount + ' HIGH');
```

This works for static data but has no reactivity. When underlying data changes in another panel, the widget stays stale until the user re-opens it.

### 7.2 New mechanism — Basic (badge count)

For widgets that only need to show a count, subscribe to the store:

```js
function mountWidget(slotEl, props) {
  renderWidget(slotEl, fetchData());

  var unsub = appDataStore.subscribe('gear', function () {
    // Re-fetch count from store and update just the number in DOM
    var count = fetchCount();
    setBind(slotEl, 'at-insp-high-count', count + ' items');
  });

  slotEl._storeUnsub = unsub;
}

function unmountWidget(slotEl) {
  if (slotEl._storeUnsub) slotEl._storeUnsub();
}
```

### 7.3 New mechanism — Advanced (full data sync)

For panels/tables that need to refresh their entire content with fresh data:

```js
function mountCrewTable(slotEl, props) {
  renderCrewTable(slotEl);

  // Subscribe to crew data changes — re-render the entire table
  var unsub = appDataStore.subscribe('crew', function () {
    // The store has been updated with new data
    // Re-render the table with the latest crew data
    refreshCrewTable(slotEl);
  });

  slotEl._crewUnsub = unsub;
}

function unmountCrewTable(slotEl) {
  if (slotEl._crewUnsub) slotEl._crewUnsub();
}
```

**How this works end-to-end (crew table example):**

```
1. User clicks "Add Member" in CrewPanel
2. CrewPanel saves the new member locally (_allMembers + _saveLocal)
3. CrewPanel calls appDataStore.notify('crew')
4. notify('crew') calls crew-specific subscribers + emits 'crew:changed' via AppEventBus
5. CrewPanel's own table re-renders (it's a subscriber)
6. Any OTHER panel/widget showing crew data also re-renders
   (e.g., a crew stats widget in the dashboard)

No panel needs to know about the other. They just subscribe to the same store key.
```

### 7.4 Which consumers benefit

| Consumer | Store key | Pattern | Reactivity gained |
|---|---|---|---|
| `FavouritesFullWidget` | `favourites` | Full data sync | Grid updates when favouriting from Discovery panel |
| `SummaryFullWidget` | `gear` | Full data sync | Pack weight reflects latest gear changes |
| `GearFullWidget`, `GearClosetFullWidget` | `gear` | Full data sync | List updates when gear is added/removed elsewhere |
| `CrewPanel` (its own grid) | `crew` | Full data sync | After external crew changes |
| `InsightsFullWidget` | `favourites`, `gear` | Badge count | Count banners update live |
| `MapFullWidget` | `crew`, `favourites` | Badge count | Distance/stats reflect latest data |

---

## 8. Detailed Design: Full Data Sync for the Crew Table Example

This is the most concrete example of the full data sync pattern. Here's how it would work:

### 8.1 Store changes

Add a `getCrewMembers()` method that returns an array (not just a count):

```js
function getCrewMembers() {
  if (_state.crew === null) {
    _loadCrew();
    return [];
  }
  return _state.crew;  // stores the full array, not just count
}

async function _loadCrew() {
  try {
    var explorers = _readLocalStorage('crew_explorers_list') || [];
    var partners = _readLocalStorage('crew_partners_list') || [];
    _state.crew = explorers.concat(partners);
  } catch (_) {
    _state.crew = [];
  }
  notify('crew');
}
```

### 8.2 CrewPanel changes

Save the full member data to the store whenever it changes:

```js
// After any mutation (save, delete, toggle, move):
function _syncCrewToStore() {
  _saveLocal(_explorers(), _partners());  // keep existing localStorage persistence
  if (window.appDataStore && typeof window.appDataStore._setCrewData === 'function') {
    window.appDataStore._setCrewData(_allMembers);
  }
}

// Each mutation calls _syncCrewToStore() instead of just _updateCrewBadge()
```

### 8.3 Panel-to-panel data sync example

If `GearOptimizerPanel` needs to know about crew changes (e.g., to recalculate pack weight per person):

```js
// In GearOptimizerPanel.mount():
if (window.appDataStore && typeof window.appDataStore.subscribe === 'function') {
  appDataStore.subscribe('crew', function () {
    var crew = window.appDataStore.getCrewMembers();
    recalculatePackWeights(crew);
  });
}
```

**No changes needed in CrewPanel** — it just calls `notify('crew')` as before. The subscribers handle the rest.

---

## 9. Implementation Order

### Phase 1 — Event bus wiring (Steps 1–4, safe & independent)

These steps replace the manual `globalUpdateSidebarBadge()` calls with event bus emits. **No store changes needed.** Panels can emit directly to the bus as a bridge solution.

| Step | What | Files | Risk |
|---|---|---|---|
| **1** | Register event bus subscriptions in `RailMounts.mjs` — `BADGE_EVENTS` → `refreshAllBadges()` | `src/shell/chrome/RailMounts.mjs` | Low |
| **2** | Replace `_updateCrewBadge()` → `globalAppEventBus.emit('crew:changed')` in CrewPanel | `src/panels/CrewPanel.mjs` | Low |
| **3** | Replace `_updateGearBadge()` → `globalAppEventBus.emit('gear:changed')` in GearOptimizerPanel | `src/panels/GearOptimizerPanel.mjs` | Low |
| **4** | Remove `globalUpdateSidebarBadge('discovery', ...)` from DiscoveryPanel mount(), emit `'favourites:changed'` on save/unsave | `src/panels/DiscoveryPanel.mjs` | Low |

### Phase 2 — Store extension (Steps 5–8, medium risk)

| Step | What | Files | Risk |
|---|---|---|---|
| **5** | Extend `appDataStore` with `_state` object, typed getters (`getGearList`, `getCrewCount`, `getAchievementsEarned`, `getNotificationCount`), keyed `subscribe(key, cb)`, generic `notify(key)` | `src/stores/appDataStore.mjs` | Medium |
| **6** | Simplify `BADGE_SOURCES` to use new store methods + `safeLength` helper | `src/shell/chrome/RailMounts.mjs` | Low |
| **7** | Wire topbar notification counter to subscribe to `notifications:changed` store event | `src/shell/chrome/ChromeMounts.mjs` | Low |
| **8** | Wire `NotificationCenter` to call `appDataStore.notify('notifications')` instead of `globalUpdateNotificationBadge()` directly | `src/components/NotificationCenter.html` | Low |

### Phase 3 — Full data sync (Steps 9–12, higher effort)

| Step | What | Files | Risk |
|---|---|---|---|
| **9** | Upgrade crew from count-only to full array: `getCrewMembers()` + `_setCrewData()` | `src/stores/appDataStore.mjs`, `src/panels/CrewPanel.mjs` | Medium |
| **10** | Upgrade gear to full data sync: ensure `getGearList()` returns the canonical array from the store | `src/stores/appDataStore.mjs`, gear panels | Medium |
| **11** | Wire high-value widgets to subscribe and re-render on store changes | Widget files | Low |
| **12** | Cleanup: remove all `_updateXBadge()` helper functions, remove manual `globalUpdateSidebarBadge()` calls | 3 panel files | Low |

---

## 10. Data Sources Reference

| Store key | Type | Current data source | Proposed data source | Used by |
|---|---|---|---|---|
| `favourites` | `Array` | `appDataStore._favourites` (exists) | Unchanged | Sidebar badge, DiscoveryPanel, FavouritesWidget |
| `gear` | `Array` | External calls (not implemented in store) | GearRepository / localStorage `td_gear_library` | Sidebar badge, GearWidget, GearClosetWidget, SummaryWidget |
| `crew` | Phase 2: `Number` → Phase 3: `Array` | localStorage `crew_explorers_list` + `crew_partners_list` | Store-managed array | Sidebar badge, CrewPanel (own grid) |
| `achievements` | `Number` | `AchievementsService.list()` | Wrapped in store | Sidebar badge (stats tab) |
| `notifications` | `Number` | Direct `globalUpdateNotificationBadge(n)` call | `NotificationCenter.getPendingCount()` (wrapped) | Topbar notification bell |

---

## 11. Open Questions

1. **Crew data granularity**: Should we jump straight to full array in Phase 2 (skipping the count-only step), or do count-first → array-later as proposed? Count-first is faster to ship; array-first is less refactoring overall.

2. **Gear data source**: `appDataStore.getGearList()` is already called in many places but doesn't exist in the store yet. Does `GearRepository` exist, or should we read from localStorage `td_gear_library`?

3. **Notification source**: Does `NotificationCenter` have a `getPendingCount()` method, or do we need to add one?

4. **Backwards compat for `subscribe(fn)`**: The current `subscribe(fn)` accepts a single function. The new `subscribe(key, fn)` needs to coexist. The proposal maps old calls to `subscribe('all', fn)`. Is this acceptable?

5. **Self-subscription**: If a panel subscribes to a store key and also writes to it, the panel will refresh itself when it writes data. This could cause unnecessary re-renders. Should subscribers be able to opt-out of self-triggered notifications? (e.g., `subscribe('crew', fn, { ignoreSelf: true })`)

6. **Topbar location badge**: This is a static display (current home location), not a counter. Should it be part of this system, or keep its existing `location:changed` event pattern?

---

## 12. Summary

| Layer | Current state | Target state |
|---|---|---|
| **Sidebar badges** | `BADGE_SOURCES` + manual `_updateXBadge()` calls | Subscribes to store events → `refreshAllBadges()` |
| **Topbar notif counter** | Direct function call from NotificationCenter | Subscribes to `notifications:changed` via store |
| **Widgets (badge count)** | Read on mount, no reactivity | Optionally subscribe to store keys for live count updates |
| **Panels/tables (full data sync)** | No cross-panel data sharing | Subscribe to store keys for full re-render on data change |
| **Store** | Favourites only, single `subscribe(fn)` | Multi-key store, keyed subscribe/notify, AppEventBus integration. Supports both count-only and full-array data types. |

**Phase 1** (steps 1–4) can be done immediately and independently — it replaces manual badge function calls with event bus emits. This is a safe, low-risk change that validates the architecture before committing to the store extension or full data sync.
