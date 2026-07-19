# Panels — Mockup Compliance Checklist

**Source of truth:** `proposal/panels_overview_mockup.html` + `proposal/dashboard_panels/*.html`
**Implementation:** `src/panels/*.mjs` + `src/shell/InspectorSlot.mjs` + rail sheets in dashboard mockup
**Last updated:** 2026-07-19

---

## 1. Document Structure

- [ ] **12-panel showcase.** Single vertical scroll, no inter-panel navigation.
- [ ] **Section headers.** Sticky, with tag + h2 + description. Gradient fade background, backdrop-filter blur.
- [ ] **Panel cards.** Glass-morphism: gradient bg, border, border-radius 20px, padding 22px, backdrop-filter blur, max-width 1180px, margin 0 24px 60px.
- [ ] **No shell/nav.** This is a design reference — navigation is provided by the shell (rail + inspector), not shown here.

---

## 2. Shared Panel Patterns

### Panel Header
- [ ] **Eyebrow.** Small uppercase label (e.g., "Plugin Integrations", "Master Inventory").
- [ ] **Title.** Outfit 850, descriptive text.
- [ ] **Status chip.** Count or status indicator (e.g., "8 of 12 enabled", "142 items · 28.6 kg total").
- [ ] **Action buttons.** Context-dependent (e.g., "+ Add item", "Export", "Reset to defaults").

### Tab Bars
- [ ] **Preferences tabs.** 6 tabs: General, Plugins (active, count 12), API Keys (count 3), Notifications, Account, Data.
- [ ] **Gear Closet tabs.** Category pills: All, Shelter, Sleep, Pack, Clothing, Cook, Water, Misc.
- [ ] **Trip History filters.** All time, 2026 (4), 2025 (12), 2024 (8), 2023 (4).
- [ ] **Tab pattern.** `role="tablist"` / `role="tab"` / `aria-selected`. Active tab has `.on` class.

### Toggle Switches
- [ ] **Plugin toggle.** 32×18px, `role="switch"`, `aria-checked`, `tabindex="0"`.
- [ ] **Widget toggle.** 44×24px, same ARIA pattern.
- [ ] **Active state.** Cyan/blue fill, white knob.

### Buttons
- [ ] **Base `.btn`.** Translucent bg, border, 10px radius, 11px uppercase, 700 weight.
- [ ] **`.btn.primary`.** Green gradient, shadow.
- [ ] **`.btn-secondary`.** Referenced in HTML but CSS may be in Styles.html.

### Chips/Pills
- [ ] **`.chip`.** Small, rounded-pill, for status/metadata.
- [ ] **`.chip.ok` / `.pill.on`.** Accent-colored active state.
- [ ] **PRO chip.** Gold gradient badge on Pro-gated features.

### Empty States
- [ ] **Not defined in mockup.** All panels show populated data. Each panel should define empty-state templates for implementation.

---

## 3. Per-Panel Checklist

### Panel 1 — Preferences

- [ ] **Tab bar.** 6 tabs with counts (Plugins=12, API Keys=3).
- [ ] **Plugin grid.** 2-column grid of `.plugin-card` items.
- [ ] **Plugin card.** Icon (36×36px) + name + description + meta chips + toggle switch.
- [ ] **Plugins shown:** Weather Forecast (Active, OpenWeather), Mock Simulator (Active), Map + Route Layers (Active), Adventure Team (inactive), Climate Trends (Active, PRO), Celestial Events (Active).
- [ ] **Footer.** "Reset to defaults" + auto-save chip.
- [ ] **Condensed view.** Quick toggles + "All settings →" link.

### Panel 2 — Map

- [ ] **Toolbar.** 4 pill toggles: Favourites (on), Routes, Trip History, Satellite.
- [ ] **Map frame.** 380px tall, `role="img"`, grid background + terrain gradient.
- [ ] **Search input.** Placeholder + ⌘K hint.
- [ ] **Controls.** Zoom In, Zoom Out, My Location (36×36px).
- [ ] **Map pins.** 5 pins: 3 fav (📍), 1 trip (🏔️), 1 history (📅).
- [ ] **Attribution.** "© OpenStreetMap · Leaflet".
- [ ] **Location bar.** Icon + name + coords + Edit + Route buttons.
- [ ] **Condensed view.** Nearest places list + "Explore all →" link.

### Panel 3 — Favourites

- [ ] **Toolbar.** Search input + category pills + "+ Add new" button.
- [ ] **Card grid.** 2 columns, 4 cards shown.
- [ ] **Fav card.** Thumbnail (72×72px) + name + coords + tags.
- [ ] **Condensed view.** Recent saved + "All 12 →" link.

### Panel 4 — Gear Closet

- [ ] **Header bar.** "142 items · 28.6 kg total" + Import CSV, Export, + Add item.
- [ ] **Toolbar.** Search + category tabs.
- [ ] **Table.** 7 columns: Item, Category (colored tag), Notes, Weight, Edit.
- [ ] **Category tags.** SHELTER (cyan), SLEEP (purple), PACK (amber), CLOTHING (pink).
- [ ] **Pagination.** "Showing 7 of 142 items" + Prev/Next.
- [ ] **v2 card view.** Image area (4:3), category overlay, body with name/meta/weight.
- [ ] **Condensed view.** Donut + category bars + heaviest items.

### Panel 5 — Gear Optimizer

- [ ] **Header bar.** "18 rules active" + Reset, Export rules, + New rule.
- [ ] **Rule list.** 7 rules, `role="listbox"`. Active rule highlighted.
- [ ] **Rules:** Min temp <0°C, Wind >25km/h, Rain >40%, UV >8, Bear zone, Altitude >3000m, Multi-day.
- [ ] **Detail pane.** Title + conditions grid (2×2) + simulator result + action buttons.
- [ ] **Simulator result.** Green gradient box with trip context + "Run again" button.
- [ ] **Action buttons.** Edit rule, Duplicate, Disable rule.
- [ ] **v2 additions.** Bulk actions bar, table view, checkboxes.
- [ ] **Condensed view.** Rule count + "Manage rules →" link.

### Panel 6 — Adventure Crew

- [ ] **Panel header.** "4 active members" + Invite + Add member.
- [ ] **Crew grid.** auto-fill minmax(240px, 1fr), 4 cards.
- [ ] **Crew card.** Avatar (48×48px circle, gradient + initials) + name + role + stats.
- [ ] **Stats per card.** Home base, pack weight, last trip, trips together.
- [ ] **v2 additions.** 3D perspective figures, drag handles, status pills, add card (dashed), composition stats.
- [ ] **Condensed view.** Member count + "Manage crew →" link.

### Panel 7 — Widget Gallery

- [ ] **Panel header.** "7 of 12 active" + "Reset to defaults".
- [ ] **Widget list.** 11 rows, each with icon (40×40px) + info + toggle switch.
- [ ] **Active widgets:** Lifetime Stats, Inspiration, Recent Activities, Favourite Locations, Achievements, Sponsor Card.
- [ ] **Inactive:** Lunar Forecast, Celestial Outlook, Trends, API Key Status.
- [ ] **v2 additions.** Card view with mini preview area, live/disabled states.
- [ ] **Condensed view.** Widget count + "Customize widgets →" link.

### Panel 8 — Celestial Outlook

- [ ] **Panel header.** "Next 90 days" + "Add to calendar".
- [ ] **Filter chips.** All (7), Sun (2), Moon (3), Meteors (1), Eclipses (1).
- [ ] **Timeline.** Vertical line + 6 event cards.
- [ ] **Event types.** Default (cyan), meteor (purple), eclipse (amber), equinox (green).
- [ ] **Events.** Buck Moon Full, Perseid Meteor Shower, Lunar Eclipse Partial, Autumnal Equinox, Annular Solar Eclipse, Hunter's Moon Full.
- [ ] **Condensed view.** Event count + "View full calendar →" link.

### Panel 9 — Lunar Forecast

- [ ] **Panel header.** "60-Day Lunar Forecast · Jul 16 – Sep 13, 2026" + Prev 60 / Next 60.
- [ ] **Current phase card.** Gradient bg, icon + phase info + "View full calendar" button.
- [ ] **20-day strip.** 20 cells, 9 phase classes (new, wax-cres, first-q, wax-gib, full, wan-gib, last-q, wan-cres).
- [ ] **Callout.** "Best dark-sky days" + pill badges.
- [ ] **Condensed view.** Current phase + illumination strip + dark-sky windows.

### Panel 10 — Trip History

- [ ] **Panel header.** "28 logged" + Export CSV + View on map.
- [ ] **Stats tiles.** 4 columns: Total Trips (28), Distance (412 km), Elevation (28.4 km), Time Out (186 hrs).
- [ ] **Filters.** All time, 2026 (4), 2025 (12), 2024 (8), 2023 (4).
- [ ] **Trip list.** 6 items, each with date badge, name + location, mini stats.
- [ ] **Condensed view.** Recent trips + "View all →" link.

### Panel 11 — User Profile

- [ ] **Hero.** Gradient bg, large avatar (84×84px) + PRO tier badge + name/handle/stats + action buttons.
- [ ] **Stats.** 28 Trips, 142 Gear items, 412 km, Since 2023.
- [ ] **Tier badges.** PRO (gold), dev (purple), basic (gray).
- [ ] **2-column grid.** Account section + Subscription section.
- [ ] **Account.** Email, Password (with "changed 14d ago" pill), 2FA (✅ Enabled), Sessions (3 active).
- [ ] **Subscription.** Plan (⭐ Pro · $4.99/mo), Status (Active), Renews on, Payment (Visa •••• 4242).
- [ ] **Connected services.** 8 services in 4-column grid.
- [ ] **Danger zone.** Export all data + Delete account.
- [ ] **Condensed view.** Not defined in mockup.

### Panel 12 — Import Data Wizard

- [ ] **Step indicator.** 3 steps: 1. Choose source (active), 2. Preview & map fields, 3. Import.
- [ ] **Method selector.** 2×2 grid, `role="radiogroup"`: Upload CSV (selected), Use default values, Drag & drop, Create from scratch.
- [ ] **Drop zone.** Dashed border, 📥 icon, "Choose file" button, format chips (.csv, .tsv, .xlsx).
- [ ] **Progress bar.** "Preview" label + fill bar (86%) + percent text.
- [ ] **Preview table.** Header with filename + row count + column count. "Format recognized" chip. Columns: Name, Category, Weight, Notes, Brand, Price. Warn rows highlighted.
- [ ] **Footer.** "47 rows detected · 3 columns auto-mapped · 0 errors" + Back + "Next: Map fields →".
- [ ] **Condensed view.** Not defined in mockup.

---

## 4. Condensed vs Full View Pattern

- [ ] **Condensed view.** Each panel has a condensed variant shown in the dashboard's rail sheet. Contains: mini summary stats + "→ Full view" link.
- [ ] **Full view.** Full panel content with all sections, tables, editors.
- [ ] **Toggle.** Full-screen button in panel header expands to `width: 100vw`.

---

## 5. Pro-Only Gating

- [ ] **Visual gating.** PRO badges/chips on Climate Trends plugin, User Profile tier badge.
- [ ] **Rail gating.** `pro-only` class on rail icons (Gear Optimizer, Celestial, Skytime, Lunar, Discovery, Crew, Stats).
- [ ] **No paywall mockup.** No disabled states or upgrade modals shown — only visual badges.

---

## 6. Accessibility

- [ ] **`role="region"` + `aria-labelledby`** on all panels.
- [ ] **`role="tablist"` / `role="tab"` / `aria-selected`** on tab bars.
- [ ] **`role="switch"` / `aria-checked`** on toggles.
- [ ] **`role="listbox"` / `role="option"` / `aria-selected`** on Gear Optimizer rule list.
- [ ] **`role="radiogroup"` / `role="radio"` / `aria-checked`** on Import Wizard methods.
- [ ] **`aria-label`** on search inputs, map frame, toggle switches.
- [ ] **Missing:** Skip links, explicit `<header>`/`<nav>`/`<main>` landmarks, `aria-live` regions.

---

## 7. Gap Tracker (Mockup vs Implementation)

| # | Element | Mockup | Implementation | Status |
|---|---------|--------|----------------|--------|
| 1 | 12 panels defined | ✅ | ✅ | ✅ Aligned |
| 2 | Shared panel chrome | ✅ | ✅ | ✅ Aligned |
| 3 | Tab bars | ✅ | ✅ | ✅ Aligned |
| 4 | Toggle switches | ✅ | ✅ | ✅ Aligned |
| 5 | Empty states | ❌ Not shown | ❌ Not implemented | 🔴 Gap |
| 6 | Condensed views | ✅ (implied) | ✅ (rail sheets) | ✅ Aligned |
| 7 | Pro gating visual | ✅ | ✅ | ✅ Aligned |
| 8 | Accessibility basics | ✅ | ✅ | ✅ Aligned |
| 9 | Preferences panel | ✅ | ✅ | ✅ Aligned |
| 10 | Map panel | ✅ | ✅ | ✅ Aligned |
| 11 | Favourites panel | ✅ | ✅ | ✅ Aligned |
| 12 | Gear Closet panel | ✅ | ✅ | ✅ Aligned |
| 13 | Gear Optimizer panel | ✅ | ✅ | ✅ Aligned |
| 14 | Adventure Crew panel | ✅ | ✅ | ✅ Aligned |
| 15 | Widget Gallery panel | ✅ | ✅ | ✅ Aligned |
| 16 | Celestial Outlook panel | ✅ | ✅ | ✅ Aligned |
| 17 | Lunar Forecast panel | ✅ | ✅ | ✅ Aligned |
| 18 | Trip History panel | ✅ | ✅ | ✅ Aligned |
| 19 | User Profile panel | ✅ | ✅ | ✅ Aligned |
| 20 | Import Data Wizard | ✅ | ✅ | ✅ Aligned |

---

## 8. Known Gaps & Next Steps

### Gaps
1. **Empty states.** No panel defines an empty-state template. Each panel needs a "no data" variant for new users.
2. **Error states.** No error/loading states shown for any panel.

### Decisions Needed
1. **Should empty states be added to the mockup?** This would help define the "first-run" experience for each panel.
2. **Should the Import Wizard be a separate flow or inline?** Mockup shows inline; could also be a shared-modal.
