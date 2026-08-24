# Dashboard — Mockup Compliance Checklist

**Source of truth:** `proposal/dashboard_mockup.html` + `proposal/dashboard_panels/*.html`
**Implementation:** `src/views/DashboardView.html` + `src/views/DashboardView.mjs` + `src/views/widgets/*.mjs`
**Last updated:** 2026-07-19

---

## How to use this checklist

1. **Before implementing** — read the section you're about to build; every item is a concrete acceptance criterion.
2. **After implementing** — walk every checkbox in that section; any unchecked item is a gap to fix before declaring done.
3. **When the mockup changes** — update the checklist first, then implement the delta.
4. **When in doubt** — prefer the mockup's visual behavior; if the implementation has a better UX pattern, update the checklist to match and document the rationale.

---

## 1. Shell Layout

- [ ] **2-column grid.** `grid-template-columns: 56px 1fr` (rail + canvas). No right inspector pane. The mockup's 3-column layout (`56px 1fr 420px`) was retired; the inspector content moved to rail sheets.
- [ ] **Grid areas.** `"topbar topbar"`, `"header header"`, `"rail canvas"`, `"footer footer"`. Hero spans full width above rail + canvas.
- [ ] **Responsive breakpoints.** At `max-width: 1180px` → 2 columns (rail + canvas). At `max-width: 767px` → single column (canvas only, rail hidden).
- [ ] **No `#webapp-modal-overlay` on dashboard.** The legacy modal overlay is not rendered inside the dashboard view. Modals use the shared-modal subsystem.

---

## 2. Top Bar

- [ ] **Brand mark.** 22×22px rounded square with blue gradient (`#4facfe → #1d4ed8`), mountain SVG inside, box-shadow glow. Text: "TRIP DIALED" in Outfit 850, 14px.
- [ ] **No Pro/Basic badge in topbar.** The mockup shows both badges but the real implementation shows neither by default (the Basic/Pro onboarding modal was removed). Badges appear only when the user explicitly chooses a plan.
- [ ] **Sunrise/sunset text.** "☀️ 6:20 sunrise" — hardcoded in mockup; in real app this comes from `globalGetSunriseSunset()` or similar.
- [ ] **Location badge.** Two variants:
  - `loc-set`: "📍 Mt Whitney, CA · 18°C" — shows home base name + temperature.
  - `loc-unset`: "📍 Set home base" — call-to-action, opens `sheet-set-location`.
  - Both are `<button>` elements with `data-sheet="set-location"`.
- [ ] **Sync text.** "synced 3s ago" — hidden when no location is set (`.hide-no-loc`).
- [ ] **Demo scenario dropdown.** `<select id="scenario-select">` with options: Default state, Active trip, Has history, New user, No location, Missing key, Empty closet, Empty optimizer, Empty crew, Empty favourites, Empty history.
- [ ] **User pill.** Avatar circle (18px) + name "Alex". Opens `sheet-profile`.

---

## 3. Hero Greeting Card

- [ ] **Glassmorphic card.** Background: `linear-gradient(135deg, rgba(16,185,129,0.08) 0%, rgba(6,182,212,0.04) 60%, transparent 100%)` over `var(--glass-strong)`. Border: `1px solid rgba(255,255,255,0.08)`. Border-radius: 20px. Padding: 22px 24px.
- [ ] **Top accent line.** 5px gradient bar (`success → accent → accent-blue`) with glow shadow, positioned at `inset: 0 0 auto 0`.
- [ ] **Time-of-day emoji.** ☀️ (morning), 🌤️ (afternoon), 🌙 (evening). Rendered in `.dashboard-hero-emoji`, font-size 36px.
- [ ] **Greeting heading.** `<h1>` with time-of-day gradient class. Text from i18n:
  - Morning: "GOOD MORNING, SCOUT"
  - Afternoon: "GOOD AFTERNOON, SCOUT"
  - Evening: "GOOD EVENING, SCOUT"
  - Gradient: `linear-gradient(135deg, #f6d365 → #fda085 → #f093fb)` (morning), `#06b6d4 → #3b82f6` (afternoon), `#a78bfa → #1e293b` (evening).
- [ ] **Sub-quote.** Italic 13px text-secondary. Default: "Long days, big ambitions. Plan your next summit." New-user variant: "Your dashboard will fill up as you plan trips and log adventures."
- [ ] **Meta chips.** Three variants, all `<span class="dashboard-chip">`:
  - Tracker chip: green dot + "Tracker online" (always visible)
  - Distance chip: 🏔️ emoji + `<span class="num" data-bind="total-km">0</span>` + "km tracked"
  - Trip chip (hidden by default): green dot + "Active: [trip name]" — shown only during active trip
  - Last-trip chip (hidden by default): 🗓️ emoji + "Last trip: [name] · [time ago]"
  - Newuser chip (hidden by default): ✨ emoji + "No trips yet — start with a preset or from scratch"
- [ ] **Primary CTA buttons.** Two variants, mutually exclusive:
  - `#dashboard-btn-plan-new`: "🚀 PLAN NEW TRIP" — visible by default, hidden during active trip
  - `#dashboard-btn-plan-next`: "📋 PLAN ANOTHER TRIP" — hidden by default, visible during active trip
  - Style: green gradient background, white text, uppercase 11px, 38px height, box-shadow.
- [ ] **More-actions dropdown.** "⋯" button (`#dashboard-hero-more-btn`) with `aria-haspopup="menu"`. Menu contains:
  - "📂 Resume Draft" (`#dashboard-btn-resume`) — hidden when no draft exists; `aria-disabled="true"` + tooltip "No saved drafts" when disabled.
  - "📥 Import CSV" (`#dashboard-btn-import`) — always enabled.
- [ ] **Customize button.** Gear emoji + "Customize" text, opens Preferences panel (`data-sheet="preferences"`).

---

## 4. Active Trip Banner

- [ ] **Visibility.** Shown only when `.dashboard-view.active-trip` class is present. Hidden by default.
- [ ] **Banner chrome.** Background: `linear-gradient(135deg, rgba(6,182,212,0.10) 0%, rgba(59,130,246,0.06) 100%)`. Border: `1px solid rgba(6,182,212,0.20)`. Border-radius: 16px. Padding: 12px 16px.
- [ ] **Icon.** 🚀 emoji, 20px.
- [ ] **Title.** Outfit 800, 13px. Format: "[Trip name] · [Location]". Example: "4-Day Sierra Loop · Mt. Whitney, CA".
- [ ] **Badges.** Inline-flex chips with icons:
  - 📅 Dates: "Aug 14 → Aug 17"
  - 🥾 Activity: "Hiking"
  - 🧍 Crew: "Solo"
  - 🔥 Difficulty: "Hard" (red-tinted: `color: #fca5a5; background: rgba(239,68,68,0.12)`)
- [ ] **Actions row.** No progress mini-bar (removed — the TripDialer widget owns progress visualization). Contains:
  - "▶ Resume Trip" button (`#at-resume-btn`) — green gradient, opens active trip workspace.
  - "End trip" button (`#at-end-btn`) — opens confirmation dialog ("Mark '[trip]' as complete?"). After confirming: removes `active-trip` class, adds `trip-completed` class, shows trip-completed banner.
- [ ] **Progress bar REMOVED from banner.** The banner no longer shows a mini progress bar. Progress visualization lives exclusively in the TripDialer widget.

---

## 5. Setup Banners (no-location, missing-key, trip-completed)

- [ ] **Shared banner chrome.** `display: none` by default; shown via `.dashboard-view.[scenario] #[id]-banner { display: flex }`. Border-radius: 16px. Padding: 12px 16px. Margin-bottom: 12px.
- [ ] **No-location banner.** (`#no-location-banner`, class `.setup-banner--loc`)
  - Icon: 📍
  - Title: "Set your home base to unlock local forecasts"
  - Sub: "We use it for sunrise/sunset, nearby trailheads, and weather on this dashboard."
  - CTA: "📍 Set location" button → opens `sheet-set-location`
  - Dismiss: ✕ button with `data-dismiss="no-location-banner"`
- [ ] **API-key banner.** (`#apikey-banner`, class `.setup-banner--key`)
  - Icon: 🔑
  - Title: "Weather Forecast plugin needs an OpenWeather API key"
  - Sub: "Live forecasts are paused until a key is added. Also waiting: 🗺️ Mapbox"
  - CTA: "🔑 Add API key" → opens Preferences → API keys
  - Dismiss: ✕ button with `data-dismiss="apikey-banner"`
- [ ] **Trip-completed banner.** (`#trip-completed-banner`, class `.setup-banner--done`)
  - Icon: 🎉
  - Title: "[Trip name] completed!"
  - Sub: trip stats summary (e.g., "18 km · 1,460 m · 5.2 kg avg base weight")
  - CTAs: "📋 Review trip log" → opens `sheet-history`, "📓 Journal" → opens `sheet-journal`
  - Dismiss: ✕ button with `data-dismiss="trip-completed-banner"`
  - Shown when `.dashboard-view.trip-completed` class is present.

---

## 6. Rail Navigation

- [ ] **Rail chrome.** `grid-area: rail`. Background: `rgba(0,0,0,0.25)`. Border-right: `1px solid rgba(255,255,255,0.06)`. Padding: 12px 0. Flex column, centered, gap 4px.
- [ ] **Rail icon sizing.** 40×40px, border-radius 10px. Icon font-size ~18px.
- [ ] **Active state.** `.rail-icon.active`: green gradient background, green text, `box-shadow: inset 0 0 0 1px rgba(16,185,129,0.35)`. Left accent bar: 3px wide, `position: absolute; left: -8px`.
- [ ] **Tooltip.** `.rail-tooltip` on hover, shows label + keyboard shortcut (e.g., "Dashboard H").
- [ ] **Rail items (in order):**
  1. 🏠 Dashboard (active by default, `aria-current="page"`)
  2. 🗺️ Trip Designer
  3. 🌟 Favourites → `sheet-favourites`
  4. 🧭 Discovery (pro-only) → `sheet-discovery`
  5. 📦 Gear Closet (pro-only) → `sheet-gear-closet`
  6. 🎯 Gear Optimizer (pro-only) → `sheet-gear-optimizer`
  7. 🧥 Crew (pro-only) → `sheet-crew`
  8. 🌌 Celestial Outlook (pro-only) → `sheet-celestial`
  9. 🌇 Skytime Line (pro-only) → `sheet-skytime`
  10. 🌙 Lunar Forecast (pro-only) → `sheet-lunar`
  11. 📋 Trip History → `sheet-history`
  12. 🏆 Achievements & Stats (pro-only) → `sheet-stats`
  13. Spacer
  14. ⚙️ Preferences → `sheet-preferences`
- [ ] **Pro-only hiding.** `.app.mode-basic .rail-icon.pro-only { display: none }`. Basic mode hides all Pro-gated rail icons.
- [ ] **Keyboard shortcuts.** Not implemented in mockup (tooltips show them but no key handlers wired).

---

## 7. Canvas Head (Filter Pills)

- [ ] **Title.** "DASHBOARD" in Outfit 850, 12px, uppercase, letter-spacing 1.4px, text-secondary color.
- [ ] **Filter pills.** Horizontal row, gap 6px:
  - "All" (`.pill.on`) — green accent background/border
  - "Conditions" — filters widgets with `data-widget-cat="cond"`
  - "Gear" — filters widgets with `data-widget-cat="gear"`
  - "Activity" — filters widgets with `data-widget-cat="activity"`
- [ ] **Customize button.** Gear emoji + "Customize" text, `margin-left: 8px`, opens Preferences panel.

---

## 8. Widget Grid

- [ ] **Grid structure.** Two rows of 3-column grids, gap 12px:
  - Row 1 (equal): `grid-template-columns: repeat(3, 1fr)` — QuickAction, Conditions, LastAdventure
  - Row 2 (featured): `grid-template-columns: 2fr 1fr 1fr` — Inspiration (span 2), LifetimeStats, TripHistory
  - Row 3 (conditional): `grid-template-columns: repeat(3, 1fr)` — TripDialer, TripQuick, spacer (hidden by default, shown during active trip)
  - Row 4 (single): `grid-template-columns: repeat(3, 1fr)` — Sponsor (centered)
- [ ] **Widget card chrome.** Background: `rgba(15,23,42,0.4)` + glass border. Border-radius: 16px. Padding: 16px. Hover: `translateY(-2px)` + green border glow.
- [ ] **Widget header.** `.w-h`: flex row, gap 8px, margin-bottom 12px. Contains emoji (16px), title (Outfit 800, 11px, uppercase, letter-spacing 1.2px, text-secondary), meta label (margin-left auto, 9.5px, text-tertiary, uppercase).
- [ ] **Filter categories.** Each widget slot has `data-widget-cat` attribute. Filtering toggles `display: none` on slots that don't match.

### 8.1 QuickAction Widget (`#slot-quick-action`)

- [ ] **Card style.** `.qa-widget`: gradient background (green → cyan), green border accent.
- [ ] **Content.** Title: "Quick Actions" or similar. Body text describing current draft status.
- [ ] **CTA button.** "🚀 Plan Your First Trip" or "📋 Plan Another Trip". Full-width, 44px height, green gradient, uppercase.
- [ ] **Stats strip.** Bottom row showing: trips count, total distance, level/rank. Separator: dashed border-top.

### 8.2 Conditions Widget (`#slot-conditions`)

- [ ] **Temperature row.** Large Outfit 850 number (36px) + emoji + "feels X°" text.
- [ ] **Sparkline.** SVG path with gradient fill, polyline stroke, hi-dot circle at peak. Height: 44px.
- [ ] **4-cell grid.** `grid-template-columns: 1fr 1fr`, gap 6px. Cells: Wind, Rain, UV, Sun. Each has uppercase label (8.5px) + value (Outfit 800, 13px, tabular-nums).
- [ ] **Empty state.** When no weather data: centered text "Set your home base to see local conditions" + CTA button.

### 8.3 LastAdventure Widget (`#slot-last-adventure`)

- [ ] **Default state.** Empty state: "Your adventures will appear here." + "Let's plan your first one!"
- [ ] **Populated state.** (`has-history` scenario): Shows 2 activity items:
  - "Completed: Maple Pass Loop" — "Jun 28 · 18km · 1,460m · 5.2 kg"
  - "Completed: Half Dome Day Hike" — "Jul 27 · 18km · 1,460m · 5.2 kg"
  - Each item: ✅ icon, name (11.5px, 700), time meta (10px, text-tertiary)
- [ ] **Hidden during active trip.** `.dashboard-active-trip .last-adventure-widget { display: none }`

### 8.4 Inspiration Widget (`#slot-inspiration`)

- [ ] **Featured card.** Gradient background (purple → cyan → green), border accent purple. Spans 2 columns in row 2.
- [ ] **Hero area.** Inner gradient card with grid pattern overlay. Min-height 124px. Contains tag, title, subtitle, CTA.
- [ ] **Actions.** Refresh button (🔄) + Settings button (⚙️) in header.
- [ ] **Empty/loading state.** Spinner ring + "GENERATING IDEAS..." text.

### 8.5 LifetimeStats Widget (`#slot-stats`)

- [ ] **4 stat rows.** Dashed border separator between rows. Hover: cyan inset shadow + background tint.
- [ ] **Rows:** Total distance (287km, +12%), Total elevation (18,420m, +8%), Longest trip (5d/85km), Avg base weight (5.8kg, −0.4kg).
- [ ] **Values.** Outfit 850, 16px, tabular-nums. Units in 10px uppercase.

### 8.6 TripHistory Widget (`#slot-history`)

- [ ] **Activity feed.** 4 items max. Each: icon square (28px) + name (11.5px, ellipsis) + time meta (10px).
- [ ] **Empty state.** "No trips yet — your completed adventures will appear here."

### 8.7 TripDialer Widget (`#slot-trip-dialer`, hidden by default)

- [ ] **Visibility.** Shown only when `.dashboard-active-trip` is present. Row 3 hidden by default (`display: none`), shown via CSS during active trip.
- [ ] **Featured card.** Spans 2 columns in row 3.
- [ ] **Header.** 🚀 emoji + "Active Trip · [name]" + "Day X of Y" meta.
- [ ] **Progress bar.** 10px height, gradient fill (cyan → green), percentage text (Outfit 850, 14px).
- [ ] **4-cell grid.** Departs in, Trailhead now, Next milestone, Gear check. Each: uppercase label (9px) + value (13px, 800).
- [ ] **CTA.** "⚠ Review gear check (3)" — green gradient button.

### 8.8 TripQuick Widget (`#slot-trip-quick`, hidden by default)

- [ ] **Visibility.** Shown only when `.dashboard-active-trip` is present.
- [ ] **Featured card.** Spans 1 column in row 3.
- [ ] **Header.** 🧭 emoji + "Trip workspace" + "Jump back in" meta.
- [ ] **6-tile grid.** `grid-template-columns: repeat(3, 1fr)`, gap 10px:
  - 🗺️ Itinerary → switches to deployed mode
  - 🎒 Gear list → opens gear-closet panel
  - ⚠️ Gear check (alert style) → opens gear-closet panel
  - 📓 Journal → switches to deployed mode
  - 🧥 Crew → opens crew panel
  - 🌡️ Conditions → switches to deployed mode
- [ ] **Tile style.** Dark background, border, border-radius 12px, padding 12px. Icon 20px, label 12px, subtext 9.5px. Alert tile: red-tinted subtext.

### 8.9 Sponsor Widget (`#slot-sponsor`)

- [ ] **Single row.** Row 4 has only this widget (centered via 3-column grid).
- [ ] **Card style.** `.support-widget`: flex row, gap 12px.
- [ ] **Content.** ☕ emoji (28px) + title "Enjoying Trip Dialed?" (Outfit 800, 12px) + body text (11px, text-secondary) + "☕ Support" button (gold gradient).
- [ ] **No inspector duplicate.** The sponsor widget appears ONLY in the widget grid. The right inspector pane was removed.

---

## 9. Scenario Behavior

### 9.1 Default State (returning user, no active trip)

- [ ] Hero greeting: time-of-day variant.
- [ ] Primary CTA: "PLAN NEW TRIP" visible, "PLAN ANOTHER TRIP" hidden.
- [ ] Meta chips: tracker + distance visible. Trip chip, last-trip chip, newuser chip hidden.
- [ ] Widget grid: all 6 base widgets shown. TripDialer/TripQuick rows hidden.
- [ ] No setup banners.
- [ ] No active-trip banner.

### 9.2 Active Trip State (`.dashboard-view.active-trip`)

- [ ] Active-trip banner: visible with trip name, date badges, difficulty, Resume + End buttons.
- [ ] Hero CTA: "PLAN NEW TRIP" hidden, "PLAN ANOTHER TRIP" visible.
- [ ] Meta chips: trip chip visible ("Active: [name]"), distance chip hidden.
- [ ] Widget grid: TripDialer + TripQuick shown. LastAdventure hidden. Inspiration hidden (mockup shows it hidden during active trip; implementation also hides it via `.dashboard-active-trip #slot-inspiration { display: none }`).
- [ ] Row 3 (trip-dialer-row) visible.

### 9.3 Has History State (`.dashboard-view.has-history`)

- [ ] Meta chips: last-trip chip visible ("Last trip: Maple Pass Loop · 12 days ago").
- [ ] LastAdventure widget: populated with 2 completed trips (not empty state).
- [ ] No active-trip banner.

### 9.4 New User State (`.dashboard-view.new-user`)

- [ ] Hero greeting: "WELCOME TO TRIP DIALED" (no time-of-day gradient on new-user heading in mockup; implementation applies time-of-day class anyway — acceptable).
- [ ] Sub-quote: "Your dashboard will fill up as you plan trips and log adventures."
- [ ] Meta chips: newuser chip visible ("✨ No trips yet — start with a preset or from scratch").
- [ ] Primary CTA: "🚀 PLAN YOUR FIRST TRIP" — opens Trip Designer directly.
- [ ] No onboarding modal. The Basic/Pro chooser was removed.
- [ ] All widgets show empty states.

### 9.5 No Location State (`.dashboard-view.no-location`)

- [ ] No-location banner: visible at top of hero section.
- [ ] Conditions widget: shows empty/degraded state ("Set your home base to see local conditions").
- [ ] Location badge: shows "Set home base" variant.

### 9.6 Missing Key State (`.dashboard-view.missing-key`)

- [ ] API-key banner: visible at top of hero section.
- [ ] Conditions widget: shows empty state (no live data without API key).

### 9.7 Trip Completed State (`.dashboard-view.trip-completed`)

- [ ] Trip-completed banner: visible with 🎉 icon, trip name, stats summary, "Review trip log" + "Journal" CTAs.
- [ ] Active-trip banner: hidden.
- [ ] Hero CTA: "PLAN NEW TRIP" visible.
- [ ] LastAdventure widget: populated with the just-completed trip.

---

## 10. Empty States

- [ ] **Gear closet empty.** `#gc-empty`: 📦 icon + "Your gear closet is empty" + "+ Add your first item" CTA.
- [ ] **Gear optimizer empty.** `#go-empty`: 🎯 icon + "No rules yet" + "Create your first rule" CTA.
- [ ] **Crew empty.** `#crew-empty`: 🧥 icon + "No crew members yet" + "+ Add crew member" CTA.
- [ ] **Favourites empty.** `#fav-empty`: ⭐ icon + "No favourites saved" + "+ Add location" CTA.
- [ ] **History empty.** `#hist-empty`: 📋 icon + "No trips yet" + "Plan your first trip" CTA.
- [ ] **Conditions empty.** 🌡️ icon + "Set your home base to see local conditions" + "Set location" CTA.
- [ ] **LastAdventure empty.** 🥾 icon + "Your adventures will appear here." + "Let's plan your first one!"
- [ ] **QuickAction empty.** 🎒 icon + "No drafts yet" + "Start planning" CTA.

---

## 11. Rail Sheets (Panels)

> Panels are extracted to `proposal/dashboard_panels/*.html`. Each opens as a right-side overlay (`position: fixed; inset: 0; justify-content: flex-end`) with a backdrop + slide-in panel (720px wide, full height).

- [ ] **Preferences** (`sheet-preferences`): Condensed quick toggles + full plugin integrations + API keys + data management + danger zone.
- [ ] **Favourites** (`sheet-favourites`): Condensed 4 saved places + full list with tags + add location.
- [ ] **Set Location** (`sheet-set-location`): Search input + "Use my location" + 4 suggestions + full map view.
- [ ] **Gear Closet** (`sheet-gear-closet`): Condensed donut + category bars + heaviest items. Full: search, sort, view toggle, tabs, table/list/grouped views, bulk actions, item detail drawer, add/edit drawer.
- [ ] **Crew** (`sheet-crew`): Condensed stats + weight spread. Full: member list + add/edit drawer.
- [ ] **Celestial Outlook** (`sheet-celestial`): Condensed current phase + dark-sky days. Full: filters, timeline.
- [ ] **Lunar Forecast** (`sheet-lunar`): Condensed current phase + illumination strip + dark-sky windows. Full: 60-day calendar.
- [ ] **Trip History** (`sheet-history`): Condensed recent trips + full timeline with stats.
- [ ] **Stats & Achievements** (`sheet-stats`): Lifetime ring + achievement grid + tip cards.
- [ ] **Gear Optimizer** (`sheet-gear-optimizer`): Rule list + rule editor + layer recommendations + swap targets.
- [ ] **Skytime Line** (`sheet-skytime`): Condensed daylight arc + sun events. Full: phase bar, legend, detailed events.
- [ ] **Discovery** (`sheet-discovery`): Condensed nearest places + full map + radius filters + POI list.
- [ ] **User Profile** (`sheet-profile`): Avatar + tier badge + connected accounts + danger zone.

---

## 12. Accessibility (a11y)

- [ ] **Skip link.** Not present in mockup; should be added as first focusable element in `<body>`.
- [ ] **ARIA landmarks.** `<header>` (topbar), `<aside>` (rail), `<main>` (canvas), `<footer>` (footer). Each has `role` or semantic tag.
- [ ] **Heading hierarchy.** Exactly one `<h1>` per page (the hero greeting). All other headings use `<h2>` or lower.
- [ ] **Button labels.** All icon-only buttons have `aria-label` (⋯, ⚙️, ✕, etc.).
- [ ] **Menu pattern.** Hero more-menu uses `role="menu"` + `role="menuitem"` + `aria-haspopup` + `aria-expanded`. Keyboard: Tab closes, Escape closes, Arrow keys navigate, Home/End jump.
- [ ] **Focus management.** Menu opens: focus steals to first item only on keyboard activation. Menu closes: focus returns to trigger.
- [ ] **Disabled state.** Resume Draft uses `aria-disabled="true"` when no draft exists. Visual: `opacity: 0.45`, `cursor: not-allowed`.
- [ ] **Screen reader announcements.** Setup banners use `role="status"`. Dynamic updates (toasts, loader) use `aria-live` regions.
- [ ] **Target sizing.** All interactive elements ≥ 44×44px (WCAG 2.5.5). Hero buttons: 38px height — **flagged: below 44px minimum**. Rail icons: 40×40px — **flagged: below 44px minimum**.
- [ ] **Color contrast.** All text meets WCAG AA (4.5:1 normal, 3:1 large). Mockup tokens use `--text-primary: #f8fafc` on `--bg-dark: hsl(210,10%,8%)` — verify in implementation.
- [ ] **Reduced motion.** `@media (prefers-reduced-motion: reduce)` disables animations (spinner, weather icons, pulse).

---

## 13. Internationalization (i18n)

- [ ] **Flat-key pattern.** All strings use `data-i18n="dashboard.xxx"` or `data-i18n-key="..."` attributes.
- [ ] **Inline dict.** `i18nDict` literal in `DashboardView.html` with `en` + `es` entries for every key.
- [ ] **Locale detection.** Chain: `localStorage.td_locale` → `navigator.language` → fallback `'en'`.
- [ ] **Locale toggle.** Language badge in topbar toggles `td_locale` between `'en'` and `'es'`, re-walks document.
- [ ] **Placeholder keys.** Hero greeting uses `data-i18n-key` (resolved in JS after mount). All other strings use `data-i18n`.

---

## 14. Interactions & State

- [ ] **Plan New Trip.** Click → `globalShellMode.set('designing')` → TripDesignerView mounts. Fallback: direct `globalMountTripDesignerView()` if mode was stale.
- [ ] **Plan Another Trip.** Same as above, but only visible during active trip.
- [ ] **Resume Draft.** Click → populates `window.__tripDesignerState` from `td_shell_designer_draft` → switches to designing mode → toast "Resumed: [name]". Disabled when no draft.
- [ ] **Import CSV.** Click → `globalClickSelectFile()` → file picker → toast "Pick a CSV file to import".
- [ ] **End trip.** Click → confirm dialog → removes `active-trip` class → adds `trip-completed` class → shows completion banner.
- [ ] **Filter pills.** Click → toggles `.on` class → filters widget slots by `data-widget-cat` match.
- [ ] **Customize button.** Click → opens Preferences panel (`globalShowPanel('preferences', { section: 'dashboard' })`).
- [ ] **Scenario dropdown.** Change → `applyScenario(value)` → toggles CSS classes + empty states + banners.
- [ ] **Home base selection.** Click set-location item → updates badge text + aria-label → closes sheet → applies `default` scenario.
- [ ] **Widget hover.** All `.widget` cards: `translateY(-2px)` + border glow + shadow increase on hover.

---

## 15. CSS Tokens & Theming

- [ ] **Design tokens.** All colors/spacing use CSS custom properties from `:root` (defined in `src/styles/Styles.html`). DashboardView.html uses `var(--palette-*)` and `var(--alpha-*)` with hex fallbacks.
- [ ] **Font stack.** Primary: `'Inter', -apple-system, BlinkMacSystemFont, sans-serif`. Display: `'Outfit', sans-serif`. Mono: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace`.
- [ ] **Border radii.** Tokenized: `--radius-sm: 8px`, `--radius: 12px`, `--radius-lg: 16px`, `--radius-xl: 20px`.
- [ ] **No inline styles.** All styling in `<style>` blocks or CSS files. Exception: `margin-left: 8px` on customize button (mockup parity).
- [ ] **No inline scripts.** All JS in `<script type="module">` or classic `<script>` includes. Exception: `onclick` handlers on mockup-only elements.

---

## 16. Widget Data Bindings

- [ ] **Hero emoji.** `data-bind="hero-emoji"` — set by `globalMountDashboardView` after mount.
- [ ] **Hero greeting.** `data-bind="hero-greeting"` + `data-i18n-key` — set by JS after i18n resolution.
- [ ] **Total km.** `data-bind="total-km"` — populated from `UserStatsRepository.get().totalKm`.
- [ ] **Active trip chip.** `data-bind="active-trip-chip"` — populated from draft name.
- [ ] **TripDialer binds.** `data-bind="tp-day"`, `tp-progress-fill`, `tp-progress-pct`, `tp-departs`, `tp-trailhead`, `tp-milestone`, `tp-gearcheck` — set by `TripDialerWidget.mjs`.
- [ ] **TripQuick binds.** None — tiles are static HTML with click handlers.
- [ ] **Conditions binds.** Temperature + 4-cell values set by `ConditionsWidget.mjs` from weather API.
- [ ] **QuickAction binds.** Drafts count + stats set by `QuickActionWidget.mjs`.

---

## 17. Gap Tracker (Mockup vs Implementation)

| # | Element | Mockup | Implementation | Status |
|---|---------|--------|----------------|--------|
| 1 | Right inspector pane | ❌ Removed | ❌ Not present | ✅ Aligned |
| 2 | Basic/Pro onboarding modal | ❌ Removed | ❌ Not present | ✅ Aligned |
| 3 | 2-column layout | ✅ | ✅ | ✅ Aligned |
| 4 | Time-of-day greeting | ✅ 3 variants | ✅ 3 variants | ✅ Aligned |
| 5 | Primary CTA text | "PLAN NEW TRIP" / "PLAN ANOTHER TRIP" | Same | ✅ Aligned |
| 6 | Active-trip banner | ✅ With progress mini-bar | ✅ With progress mini-bar | ⚠️ Banner progress bar removed per review; widget owns progress |
| 7 | TripDialer widget | ✅ | ✅ | ✅ Aligned |
| 8 | TripQuick widget | ✅ | ✅ | ✅ Aligned |
| 9 | Sponsor widget | ✅ In grid only | ✅ In grid only | ✅ Aligned |
| 10 | LastAdventure populated | ✅ (has-history) | ✅ (has-history) | ✅ Aligned |
| 11 | Conditions sparkline | ✅ | ✅ | ✅ Aligned |
| 12 | Filter pills | ✅ 4 pills | ✅ 4 pills | ✅ Aligned |
| 13 | Resume Draft disabled | ✅ aria-disabled | ✅ aria-disabled | ✅ Aligned |
| 14 | Import CSV in more-menu | ✅ | ✅ | ✅ Aligned |
| 15 | End-trip confirmation | ❌ Not in mockup | ✅ Added | ✅ Implementation improved |
| 16 | Trip-completed banner | ❌ Not in mockup | ✅ Added | ✅ Implementation improved |
| 17 | New-user CTA text | "🚀 PLAN YOUR FIRST TRIP" | Same | ✅ Aligned |
| 18 | Tips widget | ✅ In grid | ❌ Not in implementation | 🔴 Gap — Tips widget missing |
| 19 | Hero details toggle | ✅ Collapsible chips | ❌ Not in implementation | 🔴 Gap — details toggle missing |
| 20 | Demo scenario dropdown | ✅ | ✅ (mock_scenario localStorage) | ✅ Aligned |

---

## 18. Known Gaps & Next Steps

### Gaps (mockup has, implementation missing)

1. **Tips widget** (`#slot-tips`). The mockup shows a "Today's Tips" widget with 3 tip cards (preset tip, home base tip, API key tip). The implementation has no Tips widget. **Action:** Either add `TipsWidget.mjs` or remove the widget from the mockup.
2. **Hero details toggle.** The mockup has a "Details" toggle that expands/collapses secondary meta chips. The implementation shows all chips statically. **Action:** Add toggle or accept static chips as simpler UX.

### Improvements (implementation has, mockup missing)

1. **End-trip confirmation.** Implementation shows a `confirm()` dialog before clearing active trip. Mockup shows no confirmation.
2. **Trip-completed banner.** Implementation shows a celebratory banner with review/journal CTAs after trip end. Mockup has no equivalent.
3. **Resume Draft state handling.** Implementation disables Resume Draft via `aria-disabled` + tooltip when no draft exists. Mockup shows it always enabled.

### Decisions needed

1. **Should the Tips widget be built?** It's useful for new-user onboarding but adds complexity. If yes, add `TipsWidget.mjs` + slot in `WIDGET_GRID_TEMPLATE`.
2. **Should the hero details toggle be built?** Static chips are simpler and match most dashboard patterns. If no, remove from mockup.
3. **Should "Import CSV" move to Preferences?** It's currently in the hero more-menu. Moving it to Preferences → Data reduces hero clutter but adds navigation steps.
