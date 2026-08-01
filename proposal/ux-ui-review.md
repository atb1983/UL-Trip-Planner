# UL Trip Planner — UX/UI Review

Date: 2026-07-31
Reviewer: Kilo (automated codebase audit)

## 1. Flow & Onboarding

**App boot**
- `src/views/index-shell.html` mounts `#shell`; `src/controllers/DashboardController.html` handles boot cache-busting.
- No app-level loading shell is visible in the explored sources — the shell appears immediately.

**Legacy/new shell coexistence**
- `src/views/Landing.html` is the marketing entry point. After auth, `Dialog.html` is the app container.
- `src/shell/globalMountShell.mjs` no longer reads `td_shell_v2` (Phase 105 decommission), but legacy `#setup-view` is permanently hidden via CSS in `src/shell/chrome/Shell.html`.
- Users on old flags silently get the new shell.

**Mode switching**
- `src/shell/shellMode.mjs` defines three modes: `dashboard`, `designing`, `deployed`.
- The rail tabs (`Briefing`, `Gear`, `Journal`, `Ready`) are wired in `src/shell/chrome/RailMounts.mjs`, but per current behavior they route to existing modals rather than inspector panels.

**Finding**
- The onboarding-to-app transition is clean, but the dual existence of `Landing.html` (marketing) and `Dialog.html` (app) creates a hard context switch without a visible bridge for returning users who expect the app to load directly.

---

## 2. Navigation & Information Architecture

**Topbar**
- `src/shell/chrome/Topbar.html` provides location badge, weather pill, right-side actions (notifications, profile).
- Flex rules per corrections: `topbar-loc-badge` is `flex: 0 0 auto`; `topbar-weather-pill` is `flex-shrink: 0`; `topbar-right` is `flex: 0 1 auto` with `min-width: 0`.

**Rail**
- `src/shell/chrome/Rail.html` is 56px wide, fixed to the left.
- Tab buttons have `.active` state tied to `aria-current="page"`.

**Canvas**
- `#canvas` in `src/shell/chrome/Shell.html` hosts the active view (dashboard, designer, active trip).
- Inspector is 420px, toggled via inspector slot (`src/shell/InspectorSlot.mjs`).

**Finding**
- Navigation hierarchy is solid (topbar → rail → canvas → inspector).
- The rail tab labels are short, but without visible badges/counts, affordance for state (unread journal entries, gear checklist progress) is limited.

---

## 3. Dashboard & Widgets

**Layout**
- `src/views/DashboardView.html` defines the dashboard chrome with a status-badge toolbar and a widget grid.
- `src/views/DashboardView.mjs` mounts widgets via a catalogue.

**Status badges**
- Per Phase 103, badges are 48×48px (well above 44px WCAG minimum).
- Badges: location, connection, data. `globalUpdateStatusBadges()` in `src/controllers/DashboardController.html` uses Network Information API when available, falls back to `navigator.onLine`.

**Geolocation prompt**
- Phase 104 added click-to-set-home-location on the location badge via `globalHandleLocationBadgeClick` + `globalRequestHomeLocation` with high-accuracy GPS and reverse geocoding.

**Recommended gear widget**
- Moved outside `#dashboard` to span full width below the dashboard panel (`Component_RecommendedGearAside`).

**Widget catalogue**
- `src/widgets/widget-catalogue.mjs` centralizes widget categories and plugin labels.

**Finding**
- Dashboard widget grid lacks visible empty-state messaging in the reviewed sources. If no widgets are active/available, the grid may render as blank space without guidance.

---

## 4. Forms & Inputs

**Trip Designer**
- `src/views/TripDesignerView.html` has a 4-section form.
- Per project decisions, the 'When' step uses `.td-when-chip` with `aria-pressed` for active state for both Trip Start and Trip Duration.

**Where section**
- Redesigned to non-editable Location Pills that open a right-side Picker Panel.
- No inline text inputs or icon buttons for location entry.

**Standards**
- `AGENTS.md` mandates `ulForm()` for all forms, `ulAsyncState()` for async data, and zero `prompt/confirm/alert`.
- The enforcement strategy is post-generation audit scripts (`node scripts/ai-validate.mjs`).

**Finding**
- Without reading every form handler, the standards are in place, but legacy views may still contain violations.
- The project explicitly tracks 100% inline-style and 100% a11y violations across 8 legacy panels.

---

## 5. Visual & Interaction Consistency

**Design tokens**
- Canonical tokens live in `src/styles/styles/_tokens.css` and are exposed as CSS custom properties.
- Run `npm run sync:styles` to regenerate `src/styles/Styles.html`.

**Fonts**
- Inter for body, Outfit for headings.
- Self-hosted WOFF2 with `font-display: swap`.

**Controls**
- `.ul-btn`, `.ul-card`, toggle switch (`role="switch"` + `aria-checked`), segmented controls with accent-tint active state.

**Focus**
- `:focus-visible` cyan ring, no `outline: none`.

**Status indicators**
- Color-only signals need `title`/`aria-label`.

**Finding**
- Project rules are strict and comprehensive. The risk is legacy drift — older panels/components may still use hardcoded colors or inline styles.
- `npm run audit:uikit` guards against duplicated badge CSS and inlined icon glyphs.

---

## 6. Features & Coverage

**Shell modes**
- Dashboard (green), designing (purple), deployed (cyan) via CSS variables on `#shell`.

**Panels**
- Weather, Map (condensed/full), Celestial, Crew, History, Stats, GearCloset2, Briefing (placeholder), GearOptimizer (placeholder).

**i18n**
- en/es via `data-i18n` + inline `i18nDict` literals.
- Externalized i18n is deferred (Phase 6e).

**Maps**
- Leaflet in `src/components/MapView.html` (pro plugin).

**Finding**
- Placeholder panels (BriefingPanel.css, GearOptimizerPanel.css) are present but empty.
- These are either upcoming work or stubs that should either be implemented or hidden to avoid dead-end navigation.

---

## 7. Mobile / Responsive Concerns

**Breakpoints observed**
- 720px, 1180px, 1340px, 768px, 968px, 560px, 1080px across source CSS.

**Rail**
- Fixed 56px left rail consumes significant horizontal space on small screens.
- No reviewed source shows a collapsible rail or bottom-nav fallback for mobile.

**Inspector**
- 420px inspector panel is likely problematic below ~768–800px viewport width.
- No slide-over or full-screen mobile inspector pattern was observed in the reviewed files.

**Touch targets**
- WCAG 44×44px is enforced for status badges; other controls should be audited.

**Typography**
- Text scale resilience up to 200% is mandated.
- No explicit overflow/wrap strategies for small screens were found in the reviewed dashboard/designer CSS.

---

## 8. Quick Wins

1. **Add empty-state guidance to the dashboard widget grid** so blank states are actionable.
2. **Implement a mobile rail pattern** (collapse to icons or bottom nav) so the 56px rail doesn’t starve the canvas on phones.
3. **Replace placeholder panels** (Briefing, GearOptimizer) with either working content or conditional rendering so users don’t hit dead tabs.
4. **Add visible state counts/badges to rail tabs** (e.g., unread journal count, gear checklist completeness) to improve scanability.
5. **Audit legacy views for inline styles and missing ARIA** with `node scripts/ai-validate.mjs` and `npm run audit:uikit` to enforce the project’s own standards.
6. **Ensure the inspector has a mobile full-screen fallback** below 768px so the 420px panel doesn’t break layout.
7. **Close the Landing → Dialog bridge** with a brief transition or redirect so returning users aren’t surprised by the marketing shell.

---

## 9. Detailed View-by-View Notes

### Dashboard (`src/views/DashboardView.mjs`)
- **Strengths**: Status badges are large and informative; geolocation prompt on location badge is a nice touch; widget system is modular.
- **Issues**: 
  - No visible empty state for the widget grid when no widgets are configured.
  - Mini-preview states for widgets are inconsistent — some widgets show useful previews, others just show a title.
  - Widget action menu (`⋯`) is not consistently visible across all widgets after re-renders.

### Trip Designer (`src/views/TripDesignerView.mjs`)
- **Strengths**: Location Pills pattern is cleaner than inline inputs; `aria-pressed` on when-chips is good a11y.
- **Issues**:
  - The 4-step flow may be overwhelming for quick trips — consider a "quick create" mode.
  - No visible progress indicator for multi-step form completion.

### Active Trip (`src/views/ActiveTripView.mjs`)
- **Strengths**: Inspector panel pattern is powerful; focus grid surfaces key metrics.
- **Issues**:
  - Inspector panels are not consistently populated — some show templates, others are empty.
  - The side panel gear cards (`at-side-gear-weight`, `at-side-gear-category`) are hidden by default unless GearPack is in the active profile.

### Map (`src/components/MapView.html`)
- **Strengths**: Full-screen map with Leaflet; offline support via cached tiles.
- **Issues**:
  - Map is a pro plugin — free users get no map preview anywhere.
  - No visible "locate me" button on the dashboard map widget (relies on status badge click).

### Panels
- **Strengths**: Modular panel system with consistent mounting pattern.
- **Issues**:
  - Some panels are stubs (BriefingPanel, GearOptimizerPanel).
  - Panel discovery is hidden behind the `⋯` widget action menu — users may not know panels exist.

---

## 10. Consistency Audit

### Widget Mini vs Full States
| Widget | Mini Preview | Full Inspector |
|--------|-------------|----------------|
| Forecast | ✅ Emoji + temps | ✅ ForecastFullWidget |
| Map | ✅ Name + coords | ✅ MapFullWidget |
| Favourites | ✅ Count | ✅ FavouritesFullWidget |
| Near Events | ✅ Count + first | ✅ NearEventsFullWidget |
| Gear Weight | ❌ No mini | ✅ GearWeightWidget |
| Pack Weight | ✅ Total | ✅ PackWeightSummaryFullWidget |
| Elevation | ✅ Gain | ✅ ElevationProfileFullWidget |
| Hydration | ✅ L/day | ✅ HydrationTrackerFullWidget |

**Issue**: GearWeight has no mini-preview, breaking the collapsed-state pattern.

### Terminology
- "Gear Closet" vs "Gear Checklist" vs "Pack Weight" — three different names for gear-related concepts.
- "Saved Routes" vs "Last Adventure" — overlapping semantics.
- "Hydration" vs "Water" — inconsistent naming across widgets and panels.

### Color Usage
- Project tokens are well-defined, but some widgets still use hardcoded colors (`#3b82f6` blue in HydrationTracker).
- Status colors (success/warning/critical) are consistent; accent colors vary by widget category.

---

## 11. Missing Features / Gaps

1. **Offline indicator** — Network status badge exists, but no offline mode banner or sync queue.
2. **Trip sharing** — No visible share/export flow for completed trips.
3. **Search** — No global search for places, routes, or gear.
4. **Notifications center** — Badge exists, but no reviewed panel shows notification history.
5. **Gear maintenance reminders** — Notification type exists (`gearMaintenance`), but no UI to set service dates.
6. **Crew coordination** — Crew panel exists, but no trip-invite or status-sharing flow.
7. **Mobile bottom nav** — Rail is desktop-first; no mobile alternative.
8. **Keyboard shortcuts** — No reviewed shortcuts for power users.
9. **Trip templates** — No way to save and reuse trip configurations.
10. **Photo journal** — Journal is text-only; no photo attachment flow.

---

## 12. Summary Scorecard

| Dimension | Rating | Notes |
|-----------|--------|-------|
| **Flow & Onboarding** | 7/10 | Clean boot, but Landing → Dialog bridge is abrupt |
| **Navigation** | 8/10 | Solid hierarchy, but rail lacks state indicators |
| **Dashboard** | 7/10 | Modular widgets, but empty states and mini-previews are inconsistent |
| **Forms** | 7/10 | Standards are strong, but legacy violations persist |
| **Visual Consistency** | 8/10 | Token system is mature, but legacy drift is real |
| **Feature Coverage** | 6/10 | Core trip planning is covered, but sharing/search/mobile gaps |
| **Mobile Readiness** | 4/10 | Rail and inspector are not mobile-adapted |
| **Accessibility** | 7/10 | Standards are strict, but enforcement is partial |

**Overall: 6.5/10** — The app has a strong architectural foundation and modern design tokens, but suffers from legacy drift, inconsistent widget states, and missing mobile adaptations. The biggest risks are the 56px fixed rail on mobile and the 420px inspector panel below 768px.

---

*Document generated by Kilo automated codebase audit. All observations are evidence-based from repository contents.*
