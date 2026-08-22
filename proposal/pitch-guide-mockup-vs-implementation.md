# Pitch Guide v2 — Mockup vs Implementation Gap Analysis

**Mockup (spec):** `proposal/pitch_guide_multiday_campsite_mockup.html` — Pitch Guide & Campsite Simulator v2 (multiday, sun/moon tracking, generic shelter CAD)  
**Implementation:** `src/panels/PitchGuidePanel.mjs` + `src/panels/PitchGuidePanel.css` (full inspector panel), `src/views/widgets/PitchFullWidget.mjs` (right-drawer subpanel), `src/views/widgets/PitchWidget.mjs` (dashboard grid card)  
**Date:** 2026-08-22  
**Verdict rule:** *The new mockup wins almost always.* Where the implementation diverges from the mockup, the mockup behavior is the target to port. The few rows where the implementation already beats the mockup (live weather, i18n, a11y, demo honesty) are explicitly marked and kept.

---

## 1. Surface mapping

The mockup shows one prototype in **three view modes**; the implementation ships three separate surfaces that map 1:1:

| Mockup view | Implementation surface | Wiring |
|---|---|---|
| Full Simulator (single-column: blueprint canvas + surface/shelter pickers + tactical/factor grids) | `PitchGuidePanel` (`id: 'pitch-guide'`) | Registered on `globalRightInspector` (`index-shell.html`), opened via `globalShowPanel('pitch-guide')` from the dashboard Pitch widget's **Full Guide** CTA. The AT rail 'pitch' tab keeps the compact drawer (`AT_RAIL_MOUNT_FNS` → `mountPitchFull`) |
| Right Drawer (400px) | `PitchFullWidget` (`mountPitchSubPanel` / `mountPitchFull`) | Opened by the Pitch widget CTA / `openWidgetSubPanel('pitch')` |
| Widget Grid (4 day cards) | `PitchWidget` (single dashboard card) | `WidgetRegistry` slot `slot-pitch-at` |

---

## 2. Feature-by-feature comparison

Legend: 🥇 **Mockup wins → port** · ✅ **Implementation wins → keep** · ⚖️ **Mixed** · ✓ **Match**

| # | Feature | Mockup | Implementation | Verdict |
|---|---|---|---|---|
| 1 | **Time-of-day engine** — slider + presets move sun/moon on a trajectory, cast dynamic shadows, tint ambient lighting, recolor canvas, cycle the time badge icon/label (🌅/☀️/🌇/🏕️/🌙) | Full celestial engine + HUD updates | `#pgTimeSlider` / `#pgTimeText` are rendered but **never bound** — dead controls. No sun/moon elements, no shadow rotation, no ambient overlay, no time badge changes | 🥇 Mockup |
| 2 | **Wind streamlines animation** — animated flow vectors deflected around rock/tree (fast/med/lee + drift keyframes) | 4 animated vector paths with speed-tier styling | CSS keyframes exist (`.pg-windline-fast/med/lee`) but **no streamlines are rendered in the SVG** — dead CSS | 🥇 Mockup |
| 3 | **Aerodynamic alignment scoring** — rotation slider recomputes aero % → `OPTIMAL (98%)` / `MODERATE` / `POOR — WIND IN DOOR`, and updates the widget quick tip | Live scoring + HUD + tip updates | HUD badge is **hardcoded "OPTIMAL"**; no scoring math; the widget quick tip never reacts to rotation | 🥇 Mockup |
| 4 | **Canvas layer toggles** — Windlines / Sun & Moon / LNT Buffers buttons with active states | 3 functional toggles | Only 2 buttons rendered and **both unbound** (`#pgToggleWind`, `#pgToggleSun` have no click handlers); no LNT toggle; water buffer is drawn statically | 🥇 Mockup |
| 5 | **Preset overflow menu** — Storm Pitch, High Airflow Breezeway, Scenic Valley View, Crosswind Warning Check | Functional dropdown presets | **Absent** | 🥇 Mockup |
| 6 | **Per-day tactical advice** — icon + severity-color list, `N TIPS` count badge, varies per day (mockup: 3–4 tips/day) | 4-tip lists per day with 4 severity color classes | Static **2 items** (Windward Taper, Natural Shelter), no count badge, identical every day | 🥇 Mockup |
| 7 | **Pitch quality factor breakdown** — 6 per-day metrics (Wind Aero, Natural Shelter, Ground, Drainage, Condensation, LNT) + staking summary box | 6 factor bars driven by per-day data | Static **4 factors hardcoded** (75/88/65/95), no per-day data, no staking summary box | 🥇 Mockup |
| 8 | **Scenario selector** (High Alpine Traverse / Pine Creek & Granite Basin / Desert Plateau Loop) | Header dropdown, 3 curated trips | **Absent** — but implementation instead merges live weather per day (see #17) | ⚖️ Mixed |
| 9 | **Widget Grid view** — 4 side-by-side day cards (ring, wind, chips, recommended heading, "Inspect Day N") | Full comparison grid | Only a **single-card** `PitchWidget`; no multi-day grid | 🥇 Mockup |
| 10 | **Multiday timeline cards** — date ("Aug 24"), camp name, elevation line, score pill, meteo row | Date + elev + score + wind/temp per day | "Day N" label only — **no dates, no elevation, no gust** in the timeline; score pill present | 🥇 Mockup |
| 11 | **Widget card content** — day scrubber with per-day scores, hero ring, wind dir tag, micro chips (gusts/temp/rain), **mini campsite visual with live tent rotation + quick tip**, Auto-Align + Drawer View buttons | Full interactive mini preview | Score ring + wind badge + cond chips + static top tip + CTA only. `.pw-days` day-scrubber CSS is **dead** (never rendered); no mini visual, no in-widget Auto-Align, no drawer shortcut | 🥇 Mockup |
| 12 | **Per-shelter staking data** — selecting Bivy/Tarp/Lanshan/Dome updates ground type + advice ("4 Stakes · 1 Hoop · 420g", "6-8 Stakes · 2 Poles", "6 Stakes · 1 Pole (125cm)", "10-12 Stakes · DAC Dome") | Staking card + ground label react to shelter | Shelter CAD models match, but the **Staking Kit card is static "Alpine Rig" text** that never changes | 🥇 Mockup |
| 13 | **Staking & Guyline Kit card** — collapsible, live ground-type label ("Rocky Soil") | Collapsible + reactive | Static non-collapsible card | 🥇 Mockup |
| 14 | **Drawer view details** — day tabs with per-day scores (D1 88…), wind bar with gusts + temp, blueprint with creek line, location subtitle | Rich compact drawer | Day tabs are label-only (no scores); wind HUD shows speed/dir but **no gust/temp row**; blueprint has shield + tree but **no creek/water**; advice/staking text is static | 🥇 Mockup |
| 15 | **Canvas HUD richness** — top-left wind + gusts + campsite location; top-right heading + aero status; bottom-left sun/moon status + morning-sun tip | 3 rich HUDs | Top-left wind only (no gusts/location); top-right static OPTIMAL; **bottom celestial HUD never rendered** (`.pg-hud-bl` CSS is dead) | 🥇 Mockup |
| 16 | **LIVE WEATHER SYNC badge** — pulsing dot + label in the simulator header | Animated badge | **Absent** | 🥇 Mockup |
| 17 | **Data source** — per-day conditions | Static `TRIP_DATA` (hardcoded, self-consistent) | Fetches live weather per day (`wx.days[i]` + camp-time 19:00 slot) with synthetic fallback — **strictly better data** | ✅ Implementation |
| 18 | **Score consistency** | Per-day score + factors are one coherent dataset | `PitchGuidePanel` shows **synthetic fallback scores (88/58/94/82)** even when live weather merges into the day rows; the panel never calls `_computePitchScore`, unlike `PitchWidget`/`PitchFullWidget` — panel score can disagree with the conditions shown | 🥇 Mockup (fix by deriving panel score from `_computePitchScore`) |
| 19 | **Score grading** | One grader (≥80 Excellent / ≥60 / else) | **Three drifting graders**: panel `≥80/≥65/≥50`, widget/full `≥80/≥65/≥45` (color at 55), mockup ≥60 — consolidate to one canonical grader | 🥇 Mockup (unify) |
| 20 | **Upright annotations follow rotation** — DOOR / WINDWARD callouts orbit the tent as it rotates | Annotations re-positioned from rotation angle | Door annotation is **fixed** at top; only the tent geometry rotates | 🥇 Mockup |
| 21 | **Demo honesty** — banner, "Demo data / Preview" badges, API-key CTA | Static prototype (no notion of live/demo) | Demo banner + badges + API-key dialog + `_demoReason` — strictly better for production | ✅ Implementation |
| 22 | **i18n** | English-only prototype | `globalT` lookups + ES translations for demo strings | ✅ Implementation |
| 23 | **Accessibility** | Plain `div` click targets; no keyboard, no ARIA | Real `<button>`/`role="button"`/`tabindex`/`aria-expanded` + Enter/Space on accordions; reduced-motion media query in widget | ✅ Implementation |
| 24 | **Scoring contract** | Prototype scores | `_computePitchScore` is the canonical 8-factor score **shared with the trip-score blend** (`docs/scoring-reference.md`) | ✅ Implementation |
| 25 | **Aim Sunrise / Aim Sunset** buttons | Rotation presets 90°/270° | Implemented (same values) | ✓ Match |
| 26 | **Compass rose with live wind arrow** | Rotates to wind degree | Implemented (full + drawer) | ✓ Match |
| 27 | **4 generic shelter CAD models** (Bivy 420g / Tarp 280g / Lanshan 740g / Dome 2400g) | Full detail | All 4 present with weights; minor simplifications (tarp missing the second colored inner panel, big-dome missing the side guyout stakes) | ✓ Close |
| 28 | **Auto-Align Wind button** | One-click to optimal heading | Implemented in panel + drawer | ✓ Match |
| 29 | **Rotation slider** (manual heading 0–359°) | Live tent rotation + heading readout | Implemented (panel + drawer) | ✓ Match |

---

## 3. Prioritized port list (mockup → implementation)

### P0 — build the interactive core the mockup centers on
1. **Time-of-day engine** (#1): bind `#pgTimeSlider`, add sun/moon elements + trajectory, dynamic shadows (`boulderShadow`/`treeShadow` rotate + translate), ambient lighting overlay + canvas background tint, time badge icon/label cycles, bottom celestial HUD (sun/moon status + morning-sun tip). Port `setTimeOfDay()` from the mockup, including the 5 time presets.
2. **Aerodynamic alignment scoring** (#3): compute aero % from `|rotation − optimalHeading|` (mockup: `max(25, 100 − diff/180·80)`), drive the HUD badge (OPTIMAL / MODERATE / POOR—WIND IN DOOR) and the widget quick tip text.
3. **Canvas layer toggles** (#4): bind `#pgToggleWind` / `#pgToggleSun`, add an LNT Buffers toggle, and render the actual wind streamlines group so the toggles have something to hide/show.
4. **Wind streamlines** (#2): add the animated flow-vector paths (fast/med/lee) with the existing keyframes.
5. **Per-day advice + factors** (#6, #7): move the mockup's per-day `advice[]` + `factors{}` data into the itinerary generator, render the 4–tip advice list with severity colors + count badge, and the 6-factor breakdown; drop the hardcoded factors.
6. **Preset overflow menu** (#5): port the 4 presets (Storm Pitch, Breezeway, Scenic, Crosswind Check) into the panel.

### P1 — match the surfaces
7. **Timeline cards** (#10): add date labels, elevation line, and gust to each day card.
8. **Widget card** (#11): render the day scrubber with per-day scores (reuse the existing dead `.pw-days` CSS), add the mini campsite visual with live tent rotation + quick tip, and Auto-Align / Drawer View buttons.
9. **Per-shelter staking data** (#12, #13): make the staking card collapsible and reactive — ground type + advice update when the shelter changes.
10. **Drawer details** (#14): add per-day scores to day tabs, gust/temp chips to the wind bar, and the creek line to the blueprint.
11. **HUD richness** (#15): add gusts + campsite location to the top-left HUD; render the bottom celestial HUD.
12. **LIVE WEATHER SYNC badge** (#16) in the simulator header.
13. **Score consistency** (#18): derive the panel's per-day score from `_computePitchScore(dayData)` so the panel never disagrees with the conditions it displays; keep the live-merge path.

### P2 — polish & cleanup
14. **Unify score grading** (#19) into one helper shared by panel + widget + full (align thresholds).
15. **Rotating annotations** (#20): reposition DOOR / WINDWARD callouts from the rotation angle.
16. **Widget Grid view** (#9): optional — 4-day comparison grid as a follow-up surface (the mockup's strongest dashboard expression; needs a slot decision).
17. **Scenario selector** (#8): optional — if demo-mode, surface the curated scenario picker on top of the unified `WeatherDemoState` scenarios; with live weather the current per-day merge already wins.
18. **Dead CSS cleanup**: `.pg-day-tabs`/`.pg-day-tab` in `ActiveTripView.html`, `.pw-days`/`.pw-day-btn` in `PitchWidget.mjs`, `.pg-windline-*` + `.pg-hud-bl` in `PitchGuidePanel.css` (once the features land, they become live again — clean up only what stays dead).

---

## 4. Where the implementation intentionally beats the mockup (keep)

- **Live per-day weather** (camp-time evening slot) instead of static `TRIP_DATA`.
- **Canonical `_computePitchScore`** shared with the trip-score blend — do not regress the panel onto prototype-only numbers (see #18).
- **Demo-mode honesty**: `Demo data` / `Preview` badges, demo banner, API-key CTA (matches `WeatherDemoState` unification).
- **i18n** via `globalT` (EN/ES) — new mockup strings must follow the existing flat-key pattern.
- **Accessibility**: real buttons, keyboard accordions, ARIA states, reduced-motion support.
- **Plugin contract**: catalog entry (`plugin-surfaces.json5`), inspector registration, plugin gating — the mockup is a standalone HTML page with no plugin lifecycle.

---

## 5. Migration order (recommended)

1. P0-1..4 (time engine + aero scoring + toggles + streamlines) — one coherent "interactive simulator" PR.
2. P0-5 (per-day advice + factors) + P1-13 (panel score from `_computePitchScore`) — data layer, keeps all surfaces consistent.
3. P1-7..11 (surface parity: timeline, widget card, staking reactivity, drawer details, HUDs).
4. P2 (grading unification, rotating annotations, cleanup), then optionally the Widget Grid view + scenario selector.
