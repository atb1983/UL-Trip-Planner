# Widget ↔ Plugin Architecture & Contracts

**Last updated:** 2026-08-05

This document is the operating contract for how **plugins**, **widgets**, and the
**Widget Gallery** relate to each other. It exists because these pieces drifted
apart repeatedly, with symptoms like *"the Trip Preparation widget is not shown
in the widget gallery."* If you are changing plugins or widgets, read this first.
An automated guard (`npm run audit:widget-plugins`) enforces the core contract,
so the rules below are machine-checked, not just documentation.

---

## 1. The golden rules (TL;DR)

1. **One plugin per product surface.** Every widget/panel/tab must be owned by
   exactly one plugin, declared in `fixtures/plugin-surfaces.json5`.
2. **If a plugin is disabled → its widgets are not shown.** The Widget Gallery
   hides them completely; the dashboard removes them. Nothing renders as an
   empty ghost card.
3. **If a plugin is enabled and owns a widget → that widget appears in the
   Widget Gallery.** Pro-tier widgets appear but stay **locked** (🔒, disabled
   toggle) for Basic users — hidden only when the owning plugin is off.
   **If a plugin is toggled to enabled. we need to set the widget(s) as visible
4. **A widget whose `pluginId` does not exist in the plugin catalog can NEVER
   appear in the gallery.** The enablement gate fails closed for unknown ids.
   This is the bug class that hid Trip Prep / Support / Travel Tips / Trail
   Tips. `npm run audit:widget-plugins` blocks it.
5. **The plugin catalog (`fixtures/plugin-surfaces.json5`) is the authority on
   ownership.** The widget catalogue's `pluginId` field must agree with it.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Plugin** | A toggleable feature module declared in `fixtures/plugin-surfaces.json5` (id, tier, label, icon, surfaces, notifications). Persisted as `plugin_<id>` in localStorage. |
| **Widget** | A dashboard/active-trip card. Two flavours: the compact grid widget (e.g. `TripDialerWidget`) and its `*Full` inspector variant (e.g. `TripDialerFullWidget`). |
| **Slot** | The DOM id a widget mounts into (`slot-trip-dialer`, `slot-forecast`, …). The canonical key used for visibility persistence (`td_widget_visibility`) and plugin ownership. |
| **Surface** | A declared place where a plugin appears: `sidebar` (rail tab), `widget` (grid slot), `active` (AT inspector panel), `designer`, `inspector`, `badge`. |
| **Widget catalogue** | `src/widgets/widget-catalogue.mjs` → `window.__WIDGETS_CATALOGUE`. The **data source of the Widget Gallery** (label, icon, accent, category, `pluginId`, tier). |
| **Registry metadata** | `src/views/widgets/WidgetCatalogue.mjs` → `WidgetRegistry.registerMeta(...)`. Display metadata for the inspector/panel surfaces. **Not** the gallery source. |
| **Focus map** | `WIDGET_FOCUS_MAP`, generated from `surfaces.widget[].focus`. Decides which widgets land in the dashboard 🎯 Focus grid per profile. |

---

## 3. Single source of truth: `fixtures/plugin-surfaces.json5`

Every plugin is declared here, including its **widget surfaces**:

```json5
{
  id: 'weather',
  tier: 'basic',
  location: 'plugin',
  label: 'Weather Forecast',
  icon: '🌤️',
  isCard: true,
  surfaces: {
    sidebar:  [ { mode: 'deployed', tab: 'weather', label: 'Weather Detail' } ],
    widget:   [ { slot: 'slot-forecast', span: 1, tint: 'blue', label: 'Weather Window', focus: ['first-time','returning','active'] } ],
    active:   [ { panel: 'weather', dataPanelName: 'weather' } ],
    designer: [],
    inspector: [],
    badge:    [],
  },
  notifications: [ /* … */ ],
}
```

The `widget` array is the **ownership declaration**: `slot-forecast` belongs to
the `weather` plugin. A widget must never be declared on two plugins.

### Build pipeline

```bash
fixtures/plugin-surfaces.json5          # ← edit this (the authority)
        │  scripts/build-plugin-catalog.mjs   (npm run build:plugins)
        ▼
src/components/PluginCatalog.generated.html   # → window.pluginList, WIDGET_FOCUS_MAP,
                                              #   PRO/BASIC/SETTINGS/ALL plugin id arrays
        ▼
npm run build                          # full pipeline → public/
```

**Never hand-edit `src/components/PluginCatalog.generated.html`.** After editing
the json5, run `npm run build:plugins` and `npm run build`.

---

## 4. Plugin enablement semantics — `globalIsPluginEnabled(pluginId)`

Defined in `src/components/PluginsManager.html`; shared by the rail, the gallery,
the customize menu, the dashboard, and the inspector. Effective order:

1. **Unknown plugin id → `false`.** If the id is not in `pluginList`, the gate
   **fails closed**. This is deliberate: a widget referencing a non-existent
   plugin is a wiring bug, and hiding it beats silently showing it.
2. `localStorage['plugin_' + id] === 'false'` → `false` (user disabled it).
3. **Tier gate:** `tier === 'pro'` and the user is not Pro
   (`globalGetUserTier() !== 'pro'`) → `false`.
4. **Dependencies:** every id in `requires` must also be enabled (recursive).

Defaults: plugins are **enabled unless explicitly disabled**
(`plugin_<id> === 'false'`). There is no "opt-in" default for normal plugins.
`system`-tier plugins are always on (no toggle in Preferences).

**Trip Dialer — first-run default for Basic accounts.** `plugin_tripDialer` is a
*user* preference (it is POSTed to `/api/auth/preferences` on every toggle), but
plugin toggles are preserved across the account boundary by design, so a
`'false'` left on a shared browser by a previous account used to reach a brand
new Basic user and take the Trip Dialer card out of their Focus grid. When
`globalSyncUserPreferences` restores an account whose server record carries **no**
`plugin_tripDialer` value, `_seedBasicTripDialerDefault()` writes `'true'` for a
Basic account before `globalApplyPlugins` runs. An account that switched
the plugin off itself has `'false'` on the server, so the seed never overrides a
real choice (and Pro accounts are untouched; `onboarding` already seeds `'true'`
for both presets). Covered by `src/components/PluginsManager.migration.tests.js`.

**Network Control — Basic since 2026-11.** The plugin moved from `pro` to
`basic` (user request: "enabled by default for new users"). As a Pro plugin the
tier gate overrode the default, so every new Basic account landed with Network
off — the wrong default for a control that gates data fetches. It keeps its
toggle and its stored `plugin_network` flag; `_seedNetworkBasicDefault()` clears
the Pro-era `'false'` once (marker `plugin_network_tier_seed`) and mirrors
`'true'` to the server, the same one-time migration Gear Manager used. Onboarding
writes `plugin_network: 'true'` for both presets; a later explicit OFF is kept.

**Notifications — Basic since 2026-11.** The plugin moved from `pro` to
`basic` (user request: "make the notification plugin enabled by default for
basic users"). Same Pro-era pin as Network Control:
`_seedNotificationsBasicDefault()` clears a stored `plugin_notifications =
'false'` once (marker `plugin_notifications_tier_seed`) and mirrors `'true'` to
the server, while onboarding writes `plugin_notifications: 'true'` for both
presets and a later explicit OFF is kept. The plugin switch alone no longer
keeps the feed and its badge behind Pro — the individual notification TYPES
keep their own `tier` gate in the catalogue.

**Tier model**

| Tier | Visible in Preferences? | Gate |
|---|---|---|
| `system` | No (hidden) | Always enabled |
| `basic` | Yes | Only the `plugin_<id> === 'false'` toggle |
| `pro` | Yes (Pro-gated) | Toggle + user tier must be Pro |

---

## 5. The widget catalogue — gallery data source

`src/widgets/widget-catalogue.mjs` feeds **only the gallery** (and the
condensed Widgets panel via `WidgetPanel.mjs`). Each entry:

```js
{ id: 'slot-trip-dialer', label: 'Trip Dialer', icon: '🤖', accent: '#64748b',
  category: 'planning', type: 'grid', pluginId: 'tripDialer',
  desc: 'Pre-trip checklist and departure readiness — the dashboard focus slot.' }
```

| Field | Meaning | Rule |
|---|---|---|
| `id` | Slot id (`slot-*`) | Must match the dashboard slot id **and** a `surfaces.widget[].slot` when declared |
| `pluginId` | Owning plugin id | **Must exist in `fixtures/plugin-surfaces.json5`** and match the surface-declared owner. Enforced by the audit. |
| `tier` | `'basic'` (default) / `'pro'` | `pro` widgets render locked for Basic users |
| `category` / `type` | Gallery grouping / grid vs floating | — |
| `hideDefault` / `galleryFeatured` | Default visibility / condensed-panel highlight | — |

Three plugin-keyed maps in the same file provide the "Group by plugin" chips,
badges and brand glyphs, and they are **three different kinds of fact** — the
audit treats them differently on purpose:

| Map | What it is | What the audit holds it to |
|---|---|---|
| `__WIDGET_PLUGIN_ICONS` | a **copy** of each plugin's `icon` from the fixture | byte-equality with `plugin-surfaces.json5`. Change the fixture, not the copy |
| `__WIDGET_PLUGIN_LABELS` | the gallery's own **shorter vocabulary** (`Weather` for `Weather Forecast`, `Map` for `In-App Map`) | keys must be real plugin ids, and every widget-owning plugin must have an entry. Its **words** are a product decision and are never policed |
| `__WIDGET_PLUGIN_SVG` | twenty hand-written filenames under `assets/svg/plugins/` | every path must resolve to a file that exists |

Every key in all three must be a real plugin id, and every plugin that owns a
gallery widget (or a `WidgetRegistry` meta) must appear in the **labels and
icons** maps — the gallery resolves a group header through
`widget.gallery.plugin.<id>` → the labels map → the raw id, so a missing entry
is a header that reads `adventureTeam`. Seven plugins carry no label
(`statusBar`, `ultralight`, `mock`, `adventureTeam`, `activities`, `network`,
`notifications`) because **none of them owns a widget**; a widget added under
any of the seven fails the audit until it gets one.

The maps are read by six surfaces (`WidgetsPanel`, `widget-renderer`,
`widget-persistence`, `InspectorSlot`, `ActiveTripView`, `PreferencesPanel`),
which is why the shape is gated rather than reviewed per call site.

---

## 6. How the Widget Gallery decides what to show

Pipeline (`src/widgets/widget-renderer.mjs` + `src/widgets/widget-persistence.mjs`):

```
window.__WIDGETS_CATALOGUE          (every known widget)
        │  _enabledWidgets()  =  filter(w => globalIsPluginEnabled(w.pluginId))
        ▼
available widgets  ──►  gallery cards
        │                    ├─ plugin disabled → entry never renders
        │                    ├─ plugin enabled, tier pro, user basic → card renders LOCKED
        │                    └─ plugin enabled → normal card + toggle
        ▼
visibility persisted in td_widget_visibility (seeded only for enabled widgets)
```

Consequences that matter day-to-day:

- **Disabled plugin → widget hidden from the gallery, period.** It also
  disappears from the dashboard (content removed, not just hidden) and from the
  ⚙️ Customize menu and the rail badge counts.
- **Enabled plugin → widget visible in the gallery** even if the user has it
  hidden on the dashboard (the gallery toggle is how you re-show it).
- **Unknown `pluginId` → widget invisible forever** (fail-closed gate). This is
  the bug from the golden rules; the audit catches it before it ships.
- The dashboard grid, the ⚙️ Customize popover, and the rail badge all resolve
  slot→plugin ownership from `window.pluginList` **surfaces** (with a static
  fallback map in `DashboardView.mjs`), so they were already mostly correct —
  the gallery is the surface that reads `pluginId` from the catalogue directly,
  which is why the drift showed up there first.

---

## 7. Adding a widget (checklist)

1. **Slot + mount point** — add `<div id="slot-xxx" data-widget="MyWidget">` to
   the dashboard/AT grid template and to `DW_ALL_SLOTS` in `src/views/DashboardView.mjs`.
2. **Implementation** — create `src/views/widgets/MyWidget.mjs` (+ optional
   `MyWidgetFull.mjs`), register with `WidgetRegistry.register('MyWidget', …)`,
   and include it in `src/views/index-shell.html`.
3. **Registry metadata** — add `WR.registerMeta('MyWidget', { … })` in
   `src/views/widgets/WidgetCatalogue.mjs`.
4. **Ownership** — declare the surface in `fixtures/plugin-surfaces.json5`
   under the owning plugin: `widget: [ { slot: 'slot-xxx', span: 1, tint: '…', label: '…', focus: […] } ]`.
   Run `npm run build:plugins`.
5. **Gallery entry** — add the matching entry to `src/widgets/widget-catalogue.mjs`
   with the **same `pluginId`** as the surface owner. Run `npm run audit:widget-plugins`.
   If the owning plugin has no entry in `__WIDGET_PLUGIN_LABELS` or
   `__WIDGET_PLUGIN_ICONS` yet, add them in the same change — the audit fails
   a widget-owning plugin that has no gallery name or glyph (see §5).
6. **i18n** — add English + Spanish flat keys per the current pattern.
7. **Tests** — widget tests + a regression assertion in the appropriate suite.

**If the widget should always be on** (no toggle), declare it on the `system`
plugin (like `slot-support`, `slot-notes`) — do not invent a plugin id
that doesn't exist in the catalog. Trip Score is NOT system-owned: it derives
from the same advisories as Trip Insights & Warnings, so it gates on the
`insights` plugin (2026-08 user request). The Trip Dialer is also NOT
system-owned anymore: it is its own `tripDialer` basic plugin (2026-08 user
request), so both `slot-trip-dialer` and `slot-trip-dialer-at` gate on the
single `tripDialer` toggle. The Active-Trip surface carries one extra
condition on top of the toggle (user request 2026-11-27): the dialer is the
pre-flight readiness card, so `atSlotPluginHidden` hides it once
`atDeriveTripState()` reports the trip is running (`'active'`). Before the
trail it renders like any other planning card; the finished Summary step still
removes it through `AT_STEP_HIDDEN_SLOTS`.

---

## 8. Adding a plugin

1. Add the entry to `fixtures/plugin-surfaces.json5` (see the SCHEMA block at
   the top of the file). `location`: `'plugin'` (toggleable) / `'settings'` /
   `'system'` (always-on, hidden).
2. `npm run build:plugins` to regenerate the catalog.
3. If it owns widgets, add/align the gallery entries (`pluginId`) — the audit
   verifies the wiring — and add the plugin to `__WIDGET_PLUGIN_ICONS` with the
   fixture's own `icon`. A `__WIDGET_PLUGIN_LABELS` entry is only needed once it
   owns a widget; its wording is the gallery's own shorter vocabulary, not the
   plugin's `label` (§5).
4. If it should be enabled for Pro users by the onboarding presets, add
   `plugin_<id>: isPro ? 'true' : 'false'` to `src/onboarding/Onboarding_Welcome.html`.
5. Add i18n for the Preferences card label/desc if it's a new card.

---

## 9. Diagnosing "widget X is missing from the gallery"

Run the audit first — it names the exact violation:

```bash
npm run audit:widget-plugins
```

Manual checklist:

1. **Does `globalIsPluginEnabled(pluginId)` return true?** In the browser
   console: `window.globalIsPluginEnabled('<pluginId>')`.
   - `false` + plugin id unknown → the catalogue `pluginId` is stale (fix the
     catalogue, or add the plugin to `plugin-surfaces.json5`).
   - `false` + user Basic + pro plugin → tier lock (widget should still render
     **locked**, not vanish — if it's missing entirely, keep going).
2. **Is the slot declared in a plugin's `surfaces.widget`?** If not, the
   dashboard may still show it but the gallery/contract treat it as ambiguous
   (see §11 — the former `slot-elevation` ambiguity is resolved: Elevation
   Profile is Active-Trip-only and has no dashboard surface).
3. **Is the slot in `src/widgets/widget-catalogue.mjs`?** A surface without a
   catalogue entry = can't be toggled from the gallery.
4. **Does the catalogue `pluginId` match the surface owner?** Mismatch → the
   gallery responds to the wrong toggle.
5. **Is it in `DW_ALL_SLOTS` / the grid template?** No slot → nothing to mount.
6. **Check the persisted flag:** `localStorage.getItem('plugin_<id>')` —
   `'false'` disables; anything else (incl. `null`) enables.

---

## 10. The automated guard — `npm run audit:widget-plugins`

`scripts/audit-widget-plugin-mappings.mjs` (wired into `check:all`, `check:gates`,
and `npm test`):

| Check | Fails when |
|---|---|
| Unknown plugin | a catalogue `pluginId` has no plugin in `plugin-surfaces.json5` |
| Ownership parity | catalogue `pluginId` ≠ surface-declared owner for a declared slot |
| Surface coverage | a `surfaces.widget[].slot` has no catalogue entry |
| Unsurfaced slot | a catalogue slot has no surface declaration (unless explicitly allowlisted) |
| Missing `pluginId` / duplicate ids | catalogue hygiene |
| Registry meta plugin | a `WidgetRegistry` meta `pluginId` (`src/views/widgets/WidgetCatalogue.mjs`) has no plugin — `_pluginUnavailable` fails closed and clears the slot on every surface |
| Plugin display maps | a `__WIDGET_PLUGIN_LABELS` / `__WIDGET_PLUGIN_ICONS` / `__WIDGET_PLUGIN_SVG` key is not a plugin id; a widget-owning plugin has no label or no icon; an icon disagrees with the fixture's `icon`; a brand SVG resolves to no file |
| Anti-no-op floors | the run measured fewer plugins / widgets / owners / map entries than the floors in `DISPLAY_MAP_FLOORS` — a renamed global or a truncated fixture must not read as a clean tree |

Every check states something about a corpus it read, so a passing run also
**prints what it measured** (`25 plugin(s), 29 gallery widget(s), 17
widget-owning plugin(s); display maps: 18 label(s), 25 icon(s), 20 brand
svg(s)`). A smaller number in that line is the signal that a loader, a global
name or a fixture moved — not that the tree got healthier.

There are no allowlisted "unsurfaced" dashboard slots as of 2026-08: the former
`slot-elevation` ambiguity was resolved by making Elevation Profile an
Active-Trip-only widget (no dashboard catalogue entry). Removing a widget or
plugin requires updating both sources — the audit will tell you which.

---

## 11. Known inconsistencies & the 2026-08 cleanup

**Fixed 2026-08** (stale `pluginId`s that did not exist in the plugin catalog
— these widgets were permanently invisible):

| Widget | Was | Now (authority) |
|---|---|---|
| `slot-trip-dialer` (Trip Prep) | `tripDialer` ❌ | `system` (2026-08-26: re-wrapped as its own `tripDialer` basic plugin — see below) |
| `slot-support` (Support the App) | `donate` ❌ | `system` |

**Wrapped 2026-08-26** (the Trip Dialer became its own toggleable plugin):

| Widget | Was | Now (authority) |
|---|---|---|
| `slot-trip-dialer` (Trip Dialer dashboard) | `system` | `tripDialer` (basic) |
| `slot-trip-dialer-at` (Trip Dialer Active Trip) | `system` | `tripDialer` (basic) |

The `tripDialer` plugin is tier `basic`, location `plugin`, with both widget
surfaces declared on it (single toggle gates dashboard + Active Trip). The
registry meta (`WidgetCatalogue.mjs`), gallery catalogue
(`widget-catalogue.mjs`), `DashboardView.mjs` static maps, and the
`ActiveTripView.mjs` `atSlotPluginHidden` gate all reference `tripDialer`
instead of `system`. Its widget tint moved `slate` → `slate-light` because
`system` already owns the distinct `slate` color.

Same class in **`src/views/widgets/WidgetCatalogue.mjs`** (the `WidgetRegistry`
metas that drive the mount-side `_pluginUnavailable` gate — a stale id here hid
the widget from the **Active Trip** grid too, not just the gallery):

| Widget | Was | Now (authority) |
|---|---|---|
| `HydrationTracker` (Hydration & Nutrition) | `hydration` ❌ | `weather` |
| `NearbyTrails` (Nearby Trails POIs) | `hydration` ❌ | `map` |

The audit's "Registry meta plugin" check (added 2026-08) now blocks this class
in `npm run audit:widget-plugins` / `npm test`.
| `slot-tips` (Travel Tips) | `missionTips` ❌ | `travelHelper` (was `tips` until 2026-10-18 — the `tips` plugin was retired into the advice plugin, which now owns both rotating-tips widgets) |
| `slot-mission-tips-at` (Trail Tips, Active-Trip-only) | `missionTips` ❌ | `travelHelper` (was `tips` until 2026-10-18: trail advice belongs to the advice plugin, not the dashboard onboarding carousel) |
| `slot-last-adventure` | `history` ❌ | `lastAdventure` |
| `slot-lunar-phase` | `celestial` ❌ | `lunar` |
| `slot-skyline` | `celestial` ❌ | `sky` |
| `slot-hydration` | `nutrition` ❌ | `hydration` (new dedicated plugin, split from nutrition) |
| `slot-pack-weight` | *(missing from catalogue)* | added (`gearManager`) |

The `hydration` split also moved the deployed Hydration sidebar tab and the
active-trip Hydration panel from `nutrition` to the new `hydration` plugin.
There is no one-time migration seeding `plugin_hydration` from a prior
`plugin_nutrition` value: with no production users there is no prior state to
preserve, so `plugin_hydration` defaults to enabled (2026-08).

**Resolved 2026-08 (was the only deliberate, allowlisted ambiguity):**

- `slot-elevation` (Elevation Profile) was not declared in any plugin's
  `surfaces.widget` — the dashboard treated it as always-on while the gallery
  gated it by `pluginId: 'map'` (Pro). Resolved by making Elevation Profile an
  **Active-Trip-only** widget (user request): the dashboard slot, gallery
  entry, and canonical visibility id were removed, the AT mounts it in
  `slot-elevation-at` via its own profiles, and the audit allowlist is now
  empty. The canonical registry meta keeps `pluginId: 'map'` so the AT canvas
  still gates it by the Map plugin.

---

## 12. Cross-widget sync contracts (Hydration ↔ Gear Pack)

Delivered 2026-09. The Hydration & Nutrition planner and the Gear Pack are a
**two-way** component: the planner writes recommended consumable rows into the
gear checklist, and packing/unpacking those rows in the pack updates the
planner's status strip live. Contracts below are load-bearing — new consumers
must match the exact dispatch target (see the two event rows).

### Shared blocks (resupply plan, Adventure Crew)

Both blocks are rendered by **one module**, `src/views/widgets/HydrationScenarioBlocks.mjs`,
and shown by two surfaces: the full widget's Active Trip body (resupply only) and
the Hydration & Nutrition panel (both). The widget publishes the renderers on
`window.HydrationScenarioCalculator`; the panel (a classic include) reads them
there and falls back to a dynamic import of the module. The block CSS lives in
`src/styles/styles/_hydration-blocks.css` — namespaced `.htfp-*`, loaded app-wide —
so neither surface carries a copy. The crew row's bounds are the scenario
service's (`CREW_WEIGHT_*`), imported by the module, never re-declared.

### Events

| Event | Dispatch target (producer) | Producers | Consumers (bind target) |
|---|---|---|---|
| `td:hydration-changed` | **`document`** (`HydrationScenario.writeDashboardScenario`, and `HydrationTrackerFullWidget` in an Active Trip after the trip's estimate changes) | `services/HydrationScenario.mjs` (the dashboard scenario — the ONE dispatcher), `HydrationTrackerFullWidget` (Active Trip only) | GearPack AUTO-row re-derive, compact `HydrationTrackerWidget` live-sync, the Hydration & Nutrition panel's repaint — bound on `document`. Consumers re-read the state and never re-dispatch. |
 | `td:gear-closet-changed` | **`window`** | `GearPackCore._writeChecklist`, `HydrationTrackerFullWidget._writeGearChecklist`, TripDialer Pack All | TripDialer, BriefingPanel, `HydrationTrackerFullWidget._wirePackLiveSync` — all bound on `window` |

**The asymmetry is intentional and pinned by tests:** `td:hydration-changed`
fires on `document` (bubbles to `window` listeners too — strictly more
compatible). `td:gear-closet-changed` fires on `window` (**no** `document`
listener ever fires). A document-bound listener for the gear event silently
never runs — the Full widget's test suite pins this contract to keep future
consumers from repeating the original `document`-listener bug.

### Persisted state

| Key | Owner | Shape / meaning |
|---|---|---|
| `td_hnp_carry_limits` | `services/HydrationScenario.mjs` (`writeCarryLimits` is the only writer; the Hydration & Nutrition extension's configuration card is its only caller) | JSON `{ waterL, foodKg }` — the user's per-leg carry caps, each a bounded number or `null` for UNLIMITED. The resupply plan triggers when a leg's need exceeds one of them; `calculateScenario` reads it as the default cap, while an explicit `waterCarryCapacityL` / `foodCarryCapacityKg` input (the planner's slider) still wins. Missing or malformed state reads as the engine defaults (3 L / 1.5 kg); a zero or negative value means "no cap", never "carry nothing". |
| `td_hydration_scenario` | `services/HydrationScenario.mjs` (`writeDashboardScenario` is the only writer; the Hydration & Nutrition panel is its only caller) | JSON patch of the dashboard scenario: `activity`, `intensity`, `temperature`, `resupplyDays`, `partySize`, `companionWeight`, `crew` (per member `{ selected, weight }`). Merged per field, bounded where stored, announced by the service. Read by the compact widget, Nearby Trails, the Active Trip and the Gear Pack through `dashboardScenario()` — never rebuilt locally. |
| `htfp_scenario_state` | *(migration source only)* | The full widget's former dashboard-scenario document (`activity/intensity/duration/temperature/userWeight`). Read **once** by `readDashboardScenario()` when `td_hydration_scenario` is absent, reduced to the three axes that still have a control, and written forward; the document itself is left in place for a downgrade. See `docs/adr-2026-10-21-one-hydration-scenario-and-the-widget-two-modes.md`. |
| `htfp_pack_mode` | `HydrationTrackerFullWidget` | `'AUTO'` (default) or `'MANUAL'`. AUTO keeps derived rows in the checklist as unpacked entries; MANUAL never writes by itself. |
| `td_gear_checklist` | `GearPackCore._writeChecklist` (canonical writer) | `{ [item name]: boolean }` pack state. The planner writes derived rows as `false` (nothing is ever auto-packed). |
| `td_water_intake_log` | `NearbyTrailsWidget` (via `TripDialedStorage` v1, flat-key fallback pre-boot) | Per-day water/food intake log with quick-add + clear (see the widget's in-code owner/shape doc). |
| `htfp_adjust_*` | *(none — transient)* | MANUAL stepper adjustments (`packAdjust = { water, food, tabs }`) are per-mount module state, deliberately **not** persisted: tuning before Add is an ephemeral action, not a preference. |

### AUTO/MANUAL ownership latch

- AUTO mode writes derived recommendation rows (Water Carry / Food Rations /
  Electrolyte Tabs) to the checklist as **unpacked** entries and prunes stale
  plan-amount names on plan change (name-scoped — user inventory untouched).
- If a derived row is **packed** in the checklist, that can only come from the
  user (AUTO only writes `false`). The planner's `_autoManageChecklist`
  detects ownership and **hands over one-way**: mode flips to MANUAL
  (persisted), the pack is left exactly as-is (no prune of packed rows), a
  toast explains the hand-over, and forcing AUTO back re-detects ownership and
  flips straight to MANUAL again.
- MANUAL mode exposes adjust steppers (💧 ±0.25 L, 🍎 ±0.1 kg, 🧂 ±1 tab) and
  an **Add to gear checklist** CTA writing the adjusted rows unpacked; once
  added, the CTA shows "Already added · X of Y packed" and a popover lists each
  row with its packed state. The popover closes via Escape / outside-click /
  any picker close path (`_closePickers`).

### Notifications

`waterApproach` is declared on the **notifications** plugin in
`fixtures/plugin-surfaces.json5` (regenerate via `npm run build:plugins`).
`NotificationCenter.waterApproach(name, distKm)` runs the standard dedup /
pref / tier / plugin-enablement pipeline; the On-Trail Water Radar fires it
from the trip-clock approach estimate while the trip is live. As with every
notification type, it only ever fires when the notifications plugin is enabled
(the pipeline enforces this — no additional caller-side gate needed).

Severe-weather alerts (`NotificationCenter.weatherAdvisory(alert, locationName)`
→ `processMissionResult(result, locationName)`) fire from the two mission-
result seams: `DashboardController` locked-mission hydration and `index-shell`
`globalRefreshMissionData`. The producer sends through the **catalog
`severeWeather`** type — basic tier (non-pro users get severe alerts), gated
on the weather plugin, controlled by the real `notif_severeWeather` config
toggle, 12h dedup. There is deliberately **no** legacy `'weather'` bridge type
in `_FALLBACK_TYPES`: it existed only as a pro-only fallback with no config
UI and silently filtered every non-pro user (and left the toggle dead).
Consumers must send catalog types so the config-panel prefs actually gate.

## 13. A card's actions are owned by the SLOT, never by the button node

Every widget render path rewrites the card markup (`slotEl.innerHTML = …`), and
the shell re-attaches its own chrome (the WAM trigger, collapse state) after the
fact for exactly that reason — so **any listener attached to a button node dies
with the node**, leaving markup that still looks perfect, is focusable, and does
nothing at all. That is the shape of *"this is not working"* reports, and it is
why the two Pitch surfaces bind their actions to a node that survives the
rewrite instead:

- `PitchWidget.mjs` — `_bindPitchCardActions(slotEl, props, opts)` owns the
  drawer, the day scrubber, Full Guide, Camp Checklist and the API-key badge on
  the **slot** (`#slot-pitch-at` / the dashboard slot), with the latest props on
  `slotEl._pwProps` and an idempotent bind flag so a re-mount cannot stack
  handlers.
- `PitchFullWidget.mjs` — `_bindFullGuideCta(body)` owns the same actions on the
  drawer **body**, one delegated listener per render entry point.

Rules for a new widget card: bind actions on the slot (or another node the shell
owns), never per button; keep the binding idempotent; read volatile state (props,
destination params) from the owner node at click time rather than closing over
the mount-time copy. `PitchWidget.tests.js` pins the contract (a click still
opens the Camp Checklist after the markup is rewritten).

## 14. Related files

| File | Role |
|---|---|
| `fixtures/plugin-surfaces.json5` | **Authority** — plugins, surfaces, notifications |
| `fixtures/plugin-surfaces.schema.json` | JSON Schema for the above (validated by `npm run validate-config`) |
| `scripts/build-plugin-catalog.mjs` | Generates `PluginCatalog.generated.html` |
| `src/components/PluginCatalog.generated.html` | Generated — `pluginList`, `WIDGET_FOCUS_MAP`, id arrays |
| `src/components/PluginsManager.html` | `globalIsPluginEnabled`, `globalApplyPlugins`, tier, catalog exposure |
| `src/widgets/widget-catalogue.mjs` | Gallery data source (`__WIDGETS_CATALOGUE`) |
| `src/widgets/widget-persistence.mjs` | `__wg` gate helpers (`enabledWidgets`, `isLocked`, `isPluginUnavailable`) |
| `src/widgets/widget-renderer.mjs` | Gallery render functions |
| `src/views/widgets/WidgetCatalogue.mjs` | `WidgetRegistry.registerMeta` display metadata |
| `src/views/DashboardView.mjs` | Grid template, `DW_ALL_SLOTS`, dynamic surface resolution + static fallback maps |
| `src/views/DashboardCustomizeMenu.mjs` | ⚙️ Customize popover (surface-driven gating) |
| `src/panels/WidgetPanel.mjs` | Condensed Widgets panel (reads the same catalogue + gate) |
| `src/components/WidgetsPanel.html` | Full gallery orchestrator (`globalRenderWidgetGallery`) |
| `scripts/audit-widget-plugin-mappings.mjs` | **Guard** enforcing the contract |
| `docs/architecture-security-legacy-audit-2026-08.md` | Remediation roadmap tracking |
