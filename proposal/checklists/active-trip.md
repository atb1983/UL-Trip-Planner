# Active Trip Workspace — Mockup Compliance Checklist

**Source of truth:** `proposal/active_trip_workspace_mockup.html`
**Implementation:** `src/views/ActiveTripView.html` + `src/views/ActiveTripView.mjs`
**Last updated:** 2026-07-19

---

## 1. Shell Layout

- [ ] **3-column grid.** `grid-template-columns: 56px 1fr 420px` (rail + canvas + inspector). Inspector is 420px wide, scrollable.
- [ ] **Grid areas.** `"topbar topbar topbar"`, `"header header header"`, `"rail canvas inspector"`, `"footer footer footer"`.
- [ ] **Responsive breakpoint.** At `max-width: 1180px` → inspector hidden (`display: none`), rail stays, canvas takes remaining space.
- [ ] **Inspector never empty.** Default panel is Briefing. Fallback to Briefing if invalid panel requested.

---

## 2. Top Bar

- [ ] **Brand mark.** Same as dashboard: 22×22px rounded square, blue gradient, mountain SVG.
- [ ] **Title.** "TRIP DIALED" in Outfit 850.
- [ ] **Live status.** Pulsing green dot + "ON TRAIL" or "PLANNING" text.
- [ ] **User pill.** Same as dashboard.

---

## 3. Trip Header Card

- [ ] **Glassmorphic card.** Gradient top-line, glass background, border-radius 20px.
- [ ] **Trip title.** "[Trip name] · [Location]" in Outfit 800.
- [ ] **Trip badges.** Date range, activity, crew size, difficulty.
- [ ] **State badge.** Shows current state: Planning (gray), Active (green + pulse), Complete (amber).
- [ ] **Progress indicators.** Trip progress bar + gear progress bar.
- [ ] **Deploy button.** Context-sensitive:
  - Pre-deploy (review): "🔍 REVIEW X WARNING(S)" — amber, pulsing
  - Pre-deploy (ready): "✓ CONTINUE" — green, glow
  - Pre-deploy (locked): "🎒 PACK ALL RECOMMENDED GEAR (X LEFT)" — gray, disabled
  - Active: "🏁 FINISH TRIP" — green, pulsing dot
  - Complete: "📄 VIEW SUMMARY" — amber

---

## 4. Left Rail Navigation

- [ ] **Rail icons (6):**
  1. 📡 Briefing → `briefing`
  2. 🗺️ Map → `map`
  3. 🎒 Gear Pack → `gear`
  4. 💧 Hydration → `hydration`
  5. 📓 Journal → `journal`
  6. ⬛ Exit to Dashboard → dashboard
- [ ] **Active state.** Cyan gradient bg, inset border, left-edge 3px cyan bar with glow.
- [ ] **Tooltip.** Hover shows label.
- [ ] **Keyboard.** Enter/Space opens panel.

---

## 5. Canvas — Overview Cards

### Focus Section (always visible)

| Card | Title | Key Content | Lines |
|------|-------|-------------|-------|
| Debrief | Trip Summary | Stats, compare, actions (hidden unless complete) | 1936-1969 |
| Insights | Trip Insights & Warnings | 5 advisories (2 HIGH, 3 MED), open link | 1972-2022 |
| Score | Trip Score | 78/100, deductions breakdown, open link | 2025-2065 |
| Gear | Gear Progress | Ring dial, weight, category bars, finish packing CTA | 2069-2091 |
| Weather | Weather Snapshot | Sparkline, 4-day tiles, acknowledge button | 2094-2136 |
| Map | Route Map | Mini map, location rows, stats | 2139-2169 |
| Hydration | Hydration | Gauge, meta, open link | 2172-2190 |
| Today | Today's Plan | Day badge, segment, elevation SVG, stats | 2193-2226 |
| Journal | Journal | Latest note, mood/energy/sleep, quick add input | 2229-2250 |
| Celestial | Celestial & Sky | Tiles (Lunar/Sun/Celestial), open link | 2253-2276 |
| Timer | Trip Timer | Timer display, day dots, progress (hidden pre-deploy) | 2279-2303 |

- [ ] **Card chrome.** Glass background, subtle border, shadow, backdrop blur. Hover: `translateY(-2px)` + accent glow.
- [ ] **Collapsible.** Each card can collapse (`.collapsed` class). State persisted in `ovCollapseState`.
- [ ] **Secondary section.** `#ov-secondary-grid` — `opacity: 0.72`, full opacity on hover. Hidden when empty.
- [ ] **Open links.** `.ov-open-link` — cyan text + arrow, gap expands on hover.

### Specific Card Details

#### Trip Summary (Debrief)
- [ ] **Hidden unless trip complete.**
- [ ] **Stats.** Distance, elevation, duration, avg weight.
- [ ] **Compare.** Planned vs Actual vs Delta.
- [ ] **Actions.** Export report, Review journal, Summary detail, Share summary, Reopen trip.

#### Insights & Warnings
- [ ] **Warning strip.** Hero-level warning bar above cards when warnings exist.
- [ ] **Advisories.** 5 items with severity (HIGH/MED), icon, text, open link.
- [ ] **Scroll-to.** `globalScrollToInsights()` scrolls + flashes card.

#### Trip Score
- [ ] **Score ring.** 78/100, `--ring-pct`, `--ring-color`.
- [ ] **Deductions breakdown.** List of factors reducing score.
- [ ] **Click interaction.** `globalScrollToScore()` scrolls + flashes.

#### Gear Progress
- [ ] **Ring dial.** Packed vs remaining items.
- [ ] **Weight display.** Current weight + target.
- [ ] **Category bars.** Progress per category (Shelter, Sleep, Pack, Clothing).
- [ ] **Finish packing CTA.** "Mark remaining as packed" button.

#### Weather Snapshot
- [ ] **Sparkline.** 4-day temperature trend.
- [ ] **4-day tiles.** High, Low, Wind, Rain per day.
- [ ] **Acknowledge button.** "✓ Acknowledge forecast & warnings" — amber gradient, pulsing.
- [ ] **Context hint.** Dynamic text about cold snaps, kit auto-flag.

#### Route Map
- [ ] **Mini map.** 120px height, grid bg, SVG route polyline.
- [ ] **Pins.** 🚩 Trailhead, 🛺 Camp 1, 🛺 Camp 2, 🗻 Summit.
- [ ] **Stats.** Distance 58 km, Ascent 2,930 m, Days 4.
- [ ] **Click.** Opens full map panel.

#### Hydration
- [ ] **Gauge.** Water level visualization.
- [ ] **Meta.** Daily target, consumed, remaining.

#### Today's Plan
- [ ] **Day badge.** D0, D1, D2, D3.
- [ ] **Segment.** Current trail segment name.
- [ ] **Elevation SVG.** Profile of today's route.
- [ ] **Stats.** Distance, elevation gain, duration.

#### Journal
- [ ] **Latest note.** Preview of most recent entry.
- [ ] **Mood/Energy/Sleep.** Stat cards.
- [ ] **Quick add.** Input field + Enter to add note.

#### Celestial & Sky
- [ ] **Tiles.** Lunar, Sun, Celestial events for today.
- [ ] **Open link.** Opens Celestial panel.

#### Trip Timer
- [ ] **Timer display.** Large `00:00` text.
- [ ] **Subtext.** "Not started yet" / "Elapsed on trail" / "Trip complete".
- [ ] **Hidden pre-deploy.**

---

## 6. Inspector Panels (12 total)

| Panel | Trigger | Key Content | Lines |
|-------|---------|-------------|-------|
| Briefing | Default | Weather, gear, risks, sky, trends | 2727-2867 |
| Map | 📡 rail | Full map, waypoints, stats | 2321-2359 |
| Gear Pack | 🎒 rail | Category checklist, weight breakdown | 2361-2445 |
| Journal | 📓 rail | Day nav, sections, moments | 2446-2661 |
| Hydration | 💧 rail | Gauge, targets | 2664-2725 |
| Weather Detail | Briefing card | Full forecast, hourly | 2870-2902 |
| Trip Score | Score card | Detailed score breakdown | 2904-2931 |
| Smart Insights | Insights card | Warning details | 2933-2945 |
| Today's Plan | Today card | Detailed itinerary | 2947-2973 |
| Celestial & Sky | Celestial card | Full celestial events | 2975-2997 |
| Trip Timer | Timer card | Stopwatch, elapsed time | 2999-3020 |
| Trip Summary/Debrief | Complete | Full trip debrief | 3022-3040 |

- [ ] **Panel switching.** `showPanel(name)` via rail icons + card click handlers.
- [ ] **Back navigation.** Briefing detail view has back button.
- [ ] **Scroll-to.** Briefing cards scroll to detail on click.
- [ ] **Keyboard.** Rail icons: Enter/Space opens panel.

---

## 7. Briefing Panel (Default Inspector)

### Section Cards (7 total)

| Card | Title | Key Content | Interaction |
|------|-------|-------------|-------------|
| Weather | 🌡 Weather | Current conditions, forecast tiles | Opens Weather Detail |
| Gear | 🎒 Gear Checklist | Packed/total, category bars | Opens Gear Pack |
| Risks | ⚠️ Risks & Advisories | Warning list with severity | Opens Smart Insights |
| Sky | 🌇 Sky Conditions | Daylight arc, sun events | Opens Celestial & Sky |
| Trends | 📈 Weather Trends | 7-day sparkline | Opens Weather Detail |
| Pitches | ⛺ Camp Pitches | Recommended camps with details | Opens Today's Plan |
| Gear Loadout | 🎒 Gear Loadout | Recommended items, swap targets | Opens Gear Pack |

- [ ] **Detail view.** Click card → overview hides, detail shows, back button appears.
- [ ] **Back button.** Returns to briefing overview.

---

## 8. Journal Panel

### Day Navigation
- [ ] **Day tabs.** D0, D1, D2, D3, + Add day. Active day has `.active` class.

### Journal Sections (8 total)

| Section | Icon | Fields |
|---------|------|--------|
| Entry Title | ✏️ | Editable input, ✓ Saved badge |
| Mood & Energy | 😊 | Mood buttons, Sleep/Energy stat cards |
| Moments | 🏔️ | Moment cards with emoji, time, body |
| Activity | 📊 | Distance, Elevation, Duration, Pace, intensity |
| Weather Feedback | 🌡️ | Weather mood buttons, textarea |
| Plan vs Actual | 📋 | Planned/Actual/Delta, textarea |
| Tags & Notes | 🏷️ | Tag pills with × remove, textarea |
| Narrative | 📝 | Large textarea |

- [ ] **Collapse/expand.** Click section title toggles `.collapsed` class.
- [ ] **Add moment.** "+ Add Moment" button adds new moment card.
- [ ] **Remove tag.** Click × on tag pill removes it.
- [ ] **Quick add note.** Enter in overview input adds note to current day.

---

## 9. Gear Pack Panel

### Gear Categories

| Category | Icon | Items | Progress |
|----------|------|-------|----------|
| Shelter | ⛺ | 3 items | 3/3 checked |
| Sleep System | 🛌 | 3 items | 2/3 checked |
| Pack & Carry | 🥾 | 2 items | 1/2 checked |
| Clothing | 🧥 | 4 items | 2/4 checked |

- [ ] **Check/uncheck.** Click row or checkbox. Checked: green bg + checkmark + strikethrough.
- [ ] **Auto-flagged items.** ⚡ AUTO badge (amber pill) on context-aware items.
- [ ] **Weight breakdown.** Carry (cyan), Worn (gray), Food+Water (amber), Total base (green).
- [ ] **vs UL target.** Bar showing +1.4 kg over 5 kg target.
- [ ] **Finish packing.** Button marks all remaining items packed.

---

## 10. Map Panel

- [ ] **Map canvas.** 260px height, dark bg with grid pattern.
- [ ] **Route SVG.** Polyline connecting waypoints.
- [ ] **Waypoint pins.** 🚩 Trailhead, ⛺ Camp 1, ⛺ Camp 2, 🗻 Summit.
- [ ] **Badge.** Location name + elevation.
- [ ] **Stats grid.** Distance, Ascent, Days.
- [ ] **Waypoint list.** Icon + name + day/elevation.

---

## 11. States & Transitions

### Trip State Machine

| State | Value | UI Changes |
|-------|-------|------------|
| pre-deploy | Default | Gray badge, "REVIEW" or "CONTINUE" button, timer hidden |
| active | In progress | Green badge + pulse, "FINISH TRIP" button, timer visible, day dots |
| complete | Finished | Amber badge, "VIEW SUMMARY" button, debrief card visible |

### Gates
- [ ] **Weather gate.** "Acknowledge forecast" button must be clicked before deploy.
- [ ] **Packing gate.** All recommended gear must be packed before deploy.
- [ ] **Deploy unlock.** Both gates cleared → "✓ CONTINUE" button.

### Day Dots
- [ ] **Default.** Gray circle.
- [ ] **Done.** Green fill + white checkmark.
- [ ] **Current.** Cyan fill + pulse shadow.

### Progress Bars
- [ ] **Trip progress.** Cyan→blue gradient fill.
- [ ] **Gear progress.** Amber (warning) or green (success) fill.

---

## 12. Interactions

- [ ] **Deploy Mission** → transitions to active state → starts timer.
- [ ] **Finish Trip** → transitions to complete state → shows debrief.
- [ ] **Reopen Trip** → transitions back to pre-deploy.
- [ ] **Acknowledge forecast** → removes warning strip, updates state.
- [ ] **Finish packing** → marks all gear packed, updates progress.
- [ ] **Rail navigation** → switches inspector panel.
- [ ] **Briefing card click** → opens detail view.
- [ ] **Journal day nav** → switches journal content.
- [ ] **Gear check/uncheck** → updates progress ring + weight calc.
- [ ] **Collapse cards** → persists in `ovCollapseState`.

---

## 13. Accessibility

- [ ] **ARIA landmarks.** `role="navigation"` on rail, `role="region"` on panels.
- [ ] **Panel switching.** `data-panel` attributes, keyboard Enter/Space.
- [ ] **Gear checkboxes.** `aria-checked` on `.cb` elements.
- [ ] **Collapse buttons.** `aria-expanded` toggles.
- [ ] **Focus-visible.** Cyan outline on gear checkboxes, rail icons.
- [ ] **Skip link.** Not present in mockup.

---

## 14. CSS Tokens

- [ ] **Design tokens.** Same as dashboard.
- [ ] **Font stacks.** Inter (body), Outfit (headings), JetBrains Mono (data).
- [ ] **Animations.** `pulse`, `ov-score-pulse`, `ov-ack-pulse`, `ov-deploy-ready`, `ov-wave`, `wx-*` variants.
- [ ] **Reduced motion.** `@media (prefers-reduced-motion: reduce)` disables `.wx-anim`.

---

## 15. Gap Tracker (Mockup vs Implementation)

| # | Element | Mockup | Implementation | Status |
|---|---------|--------|----------------|--------|
| 1 | 3-column layout | ✅ | ✅ | ✅ Aligned |
| 2 | Trip header card | ✅ | ✅ | ✅ Aligned |
| 3 | Left rail (6 icons) | ✅ | ✅ | ✅ Aligned |
| 4 | Overview cards (11) | ✅ | ✅ | ✅ Aligned |
| 5 | Inspector panels (12) | ✅ | ✅ | ✅ Aligned |
| 6 | Briefing panel (7 cards) | ✅ | ✅ | ✅ Aligned |
| 7 | Journal panel (8 sections) | ✅ | ✅ | ✅ Aligned |
| 8 | Gear Pack panel | ✅ | ✅ | ✅ Aligned |
| 9 | Map panel | ✅ | ✅ | ✅ Aligned |
| 10 | Deploy button state machine | ✅ 5 states | ✅ | ✅ Aligned |
| 11 | Trip state machine | ✅ pre-deploy/active/complete | ✅ | ✅ Aligned |
| 12 | Warning strip | ✅ | ✅ | ✅ Aligned |
| 13 | Day dots | ✅ | ✅ | ✅ Aligned |
| 14 | Score ring | ✅ | ✅ | ✅ Aligned |
| 15 | Timer | ✅ | ✅ | ✅ Aligned |
| 16 | Debrief (complete state) | ✅ | ✅ | ✅ Aligned |
| 17 | Keyboard shortcuts footer | ✅ | ✅ | ✅ Aligned |
| 18 | Card collapse/expand | ✅ | ✅ | ✅ Aligned |
| 19 | Collapsible sections | ✅ | ✅ | ✅ Aligned |
| 20 | Inspector never empty | ✅ Briefing default | ✅ Briefing default | ✅ Aligned |

---

## 16. Known Gaps & Next Steps

### Gaps
None identified — implementation closely matches mockup.

### Improvements
1. **Secondary section redistribution.** Mockup shows `globalArrangeOverviewSections()` redistributing cards between focus and secondary grids. Verify this logic matches intended UX.
2. **Journal moment cards.** Mockup shows 3 pre-populated moments. Ensure empty state is handled gracefully.
