# Trip Guide & Mission Navigator — Specification & Behavior

**Document Status:** Approved Design Specification (audited 2026-08-22)
**Mockup Reference:** [`proposal/trip_guide_companion_mockup.html`](file:///Users/alex/Documents/UL%20Trip%20Planner/UL-Trip-Planner/proposal/trip_guide_companion_mockup.html)
**Target Files:**
- Focus Widget: `src/views/widgets/TripPrepWidget.mjs` (adaptive 1-Slot Compact & 2-Slot Wide variants)
- Inspector Panel: `src/views/widgets/TripPrepFullWidget.mjs` (right-inspector Full variant)
- Rule Engine: co-located inside the two widget modules (see §8 — the widget files are import-free
  window-attached modules by contract, so the rule matrix lives inline, not in a separate service)
- Metadata & Catalogue: `src/widgets/widget-catalogue.mjs`, `src/views/widgets/WidgetCatalogue.mjs`

---

## 1. Executive Summary & Purpose

The **Trip Guide & Mission Navigator** (the Active-Trip **Trip Preparation** widget) is an adaptive
focus widget supporting both **1-Slot Compact** and **2-Slot Wide** grid formats. It anchors the
**🎯 Focus / Everything Else** grid of the Active Trip workspace.

### Key Capabilities & Philosophy:
1. **Deduplicated from Hero:** Omits static trip labels and coordinates that already exist in the Active Trip Hero, dedicating 100% of space to actionable guidance.
2. **Proactive Intelligence (1-Tap Actions):** Automatically evaluates live trip data (weather, pack checklist, campsite wind, solar sunset countdown) and serves 1-tap optimization action pills.
3. **User Discard Autonomy:** Every recommendation includes an inline **`[✕ Dismiss]`** button. Dismissed suggestions can be reviewed or restored from the Inspector.
4. **Advisory & Navigation Seam:** Does **not** directly start or finish the trip. Provides deep links to the Launch Briefing, Trail Map Navigator, and Trip Wrap Hub.
5. **Strict Plugin Awareness:** Fails closed if a plugin is disabled (`weather`, `pitch`, `gearManager`, `map`, `journal`, `crew`), preventing ghost suggestions. Suggestions are additionally **data-gated**: a rule only fires when the data it depends on is actually available (weather via `__tdWeatherService`/`WeatherInteractor`, gear via `td_gear_checklist`). No fabricated facts are ever rendered.

---

## 2. Layout Specifications: 1-Slot vs 2-Slot Modes

The widget adapts to the **actual grid slot width** (measured at mount; no persisted preference):

- Width ≥ 380px → 2-Slot Wide (`.tp-span-2`): body splits into two columns —
  **suggestion feed (1.25fr)** + **tracker/telemetry (1fr)**; the footer shows the full tool group.
- Width < 380px → 1-Slot Compact (`.tp-span-1`): body stacks vertically; only the **first**
  applicable suggestion renders; the tracker collapses under the feed.

### Mode B: 2-Slot Wide Widget (`.tp-span-2`)

```text
+-----------------------------------------------------------------------------------------------+
| 🚀 Trip Preparation & Readiness                   [ 80% Ready ]          [ 🎛️ Inspector ]     |
+-------------------------------------------------------------------+---------------------------+
| 💡 PROACTIVE ADVISOR FEED                                         | 🛡️ VERIFICATION RADAR      |
| ┌───────────────────────────────────────────────────────────────┐ | [=== Progress 80% ======] |
| │ 🌤️ Rain at 08:30. Shifting to 06:45 AM avoids 90% rain.       │ |                           |
| │    [ ⚡ Shift 06:45 ]  [ ✕ Dismiss ]                          │ | ⏰ 06:45 AM               |
| ├───────────────────────────────────────────────────────────────┤ | 🎒 18/21 pkd (4.8 kg)     |
| │ 🎒 3 items remaining in checklist (Shelter, Filter, Layer).   │ | 🌤️ Clear (0% Rain)       |
| │    [ ⚡ Pack All (3) ]  [ ✕ Dismiss ]                         │ |                           |
| └───────────────────────────────────────────────────────────────┘ |                           |
+-------------------------------------------------------------------+---------------------------+
| [ 🎒 Gear Pack ]  [ 🌤️ Forecast ]  [ 🏕️ Pitch Guide ]   Ready to depart? View in Launch Briefing → |
+-----------------------------------------------------------------------------------------------+
```

---

## 3. The 4-State Lifecycle (bound to real trip state)

| State | Derivation | Widget Title | Status Badge |
| :--- | :--- | :--- | :--- |
| `idle` | no `td_shell_designer_draft` | `Trip Preparation & Readiness` | `Idle` |
| `prep` | draft exists + `atDeriveTripState() === 'pre-deploy'` | `Trip Preparation & Readiness` | `N% Ready` (warning/success) |
| `active` | draft + `atDeriveTripState() === 'active'` (or legacy `isMissionLocked` / `mission_deployed_at`) | `Trail Companion · Day N Live` | `🟢 On Trail · HH:MM` (pulse cyan) |
| `wrap` | draft + `atDeriveTripState() === 'complete'` (or `isMissionCompleted` / `mission_completed_at`) | `Trip Debrief & Wrap-Up` | `Completed` (emerald) |

The widget prefers the canonical `window.atDeriveTripState()` seam (single source for the AT
stepper/score/insights) and falls back to the legacy `window.isMissionLocked` /
`window.isMissionCompleted` flags only when the seam is absent (e.g. isolated widget tests).

**Centerpiece per state:** prep → 5-Pillar Verification Progress Track; active → interactive
waypoint stepper; wrap → trail stats row; idle → designer-launch prompt.

---

## 4. Proactive Suggestion Engine (Rule Matrix)

Each suggestion renders with an immediate action pill and a dismiss cross `[✕]`. Every rule is
**plugin-gated AND data-gated** — the required data source is listed per rule; when the data is
unavailable the rule simply does not fire (the "all clear" state shows instead).

| Rule ID | Phase | Required Plugins | Trigger Condition | 1-Tap Action Pill (Result) |
| :--- | :--- | :--- | :--- | :--- |
| `weather_shift` | `prep` | `weather` | Rain probability > 40% at the planned start (from `getWeatherData().days[0].hourly`/`current.rain`). | **`[⚡ Shift]`** (updates `draft.startTime` to the first clear hour; dismisses rule). |
| `gear_pack` | `prep` | `gearManager` | `td_gear_checklist` has unpacked items. | **`[⚡ Pack All (n)]`** (marks all checklist items packed). |
| `camp_pitch` | `prep` | `pitch` (+ `weather` for wind) | Target campsite wind > 20 km/h (from weather data); if no wind data, a generic "verify pitch" rule fires instead. | **`[🏕️ Check Pitch]`** (opens the Pitch full panel). |
| `sunset_pitch` | `active` | `weather`, `pitch` | Sunset within ≤ 75 mins (from weather sunrise/sunset). | **`[🏕️ Camp Pitch]`** (opens Pitch full panel). |
| `water_refill` | `active` | `map` | On-trail (never in prep). | **`[💧 Hydration]`** (opens the Hydration full panel — no fabricated "logged" toast). |
| `dead_weight` | `wrap` | `gearManager` | `td_gear_checklist` has items. | **`[⚖️ Review Gear]`** (opens the Gear Pack full panel — no fabricated gram totals). |

Dismissals persist under the existing `td_guide_dismissed_suggestions` (JSON `string[]`); the
Inspector panel lists the count and offers **`[ Restore ]`**.

---

## 5. Rich Right Inspector Panel (`TripPrepFullWidget.mjs`)

Sections (phase-aware — section 1 changes with the lifecycle; sections 2–3 are constant):

1. **State pillar list:** `prep` → 5-pillar Go/No-Go radar (Route / Weather / Gear / Pitch / Crew,
   each derived from real state, `n/a` when its plugin is off); `active` → waypoint milestones;
   `wrap` → gear-review audit.
2. **💡 Proactive Advisor Controls:** dismissed-suggestion count + **`[ Restore Dismissed ]`**.
3. **🔌 Connected Plugin Matrix (Auto-Gated):** real green/grey status dots for the 6 connected
   plugins (`weather`, `pitch`, `gearManager`, `map`, `journal`, `crew`), read from
   `globalIsPluginEnabled` — never fabricated.

---

## 6. Persistence & Data Contracts

| Key | Format | Usage |
| :--- | :--- | :--- |
| `td_shell_designer_draft` | JSON | Read/mutate trip start time, destination, route ID. |
| `td_gear_checklist` | JSON (array or `{name: bool}`) | Read/mutate packed items. |
| `td_guide_dismissed_suggestions` | JSON `string[]` | Set of dismissed suggestion IDs for the active trip draft. |

> **Removed in audit (2026-08-22):** the draft spec proposed `td_guide_slot_span` (1|2). Per
> AGENTS.md §4.3 every persisted key needs a documented owner/migration/removal plan, and the
> slot span is a **grid-layout concern** the AT arrange owns (`.span-2` grid classes), not a
> widget preference. The widget measures its container width at mount instead. Do not reintroduce
> the key.

---

## 7. Canonical Implementation Rules (audit 2026-08-22)

- **Design tokens only:** `var(--accent)`, `var(--success)`, `var(--warning)`, `var(--text-*)`,
  `var(--radius-*)`, Outfit/Inter/JetBrains Mono. No one-off palette.
- **Shared card contract:** the shell rides the shared `.widget`/`--widget-card-bg` system; it
  sets no opaque background of its own (the 3px accent top-bar + indigo border are TripPrep identity).
- **No inline `onclick`:** all interactions wire via `addEventListener` after render.
- **i18n:** every user-facing string goes through the flat-key `window.i18nDict` dict with EN + ES
  entries (`dashboard.widget.tripPrep.*`); no hardcoded English in the template.
- **a11y:** `<button type="button">` for every control, `aria-label`s, `:focus-visible` states,
  keyboard activation for the waypoint pips, `prefers-reduced-motion` respected.
- **No new window globals:** the widgets keep their existing `mount*/unmount*` + `WidgetRegistry`
  registrations only (window-namespace baseline unchanged).

---

## 8. Why the rule engine is co-located (not `src/services/TripGuideAdvisor.mjs`)

The original draft listed a `TripGuideAdvisor.mjs` service. The widget modules are **import-free,
window-attached** by test contract (`TripPrepWidget.tests.js` asserts no `import`/`export`
statements), matching the GAS-style include pipeline. Extracting a service would require either
breaking that contract or adding a new window bridge — both against AGENTS.md §4.6/§8. The rule
matrix is therefore a pure, testable section inside each widget module (same seam the previous
TripPrep widget already used). Revisit only if the rule set grows past ~6 rules and a dedicated
ESM service with real `import` becomes viable.
