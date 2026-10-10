# Mobile Readiness Assessment — Concrete Findings

**Date:** 2026-10-10  
**Status:** Mobile-capable, not 100% mobile-ready

---

## What's Already There (Verified in Code)

### Mobile Shell (`src/styles/styles/_mobile-shell.css`)
- Safe-area insets via `env(safe-area-inset-*)`
- 44px touch targets for common controls (buttons, `.tab-btn`, `.header-btn`, `.icon-btn`, etc.)
- Bottom-nav primitive (`.mobile-bottom-nav`) — exists but **not wired into shell**
- Responsive breakpoints: ≤768px, ≤480px, ≤380px
- Dynamic viewport height via `100dvh` on `#shell-canvas`

### Phone Layout Behavior (Shell.html lines 1015-1091)
- **≤768px**: Auto-height grid rows, safe-area padding on topbar/footer
- **≤480px**: Full grid reflow — single column, rail becomes **last row** (bottom tab bar)
  - All sidebar states neutralized (disabled/auto-hide/labels/designing)
  - Desktop edge tabs (peek/reopen) hidden
  - Rail overflow-y: auto, fixed 44px tab height
- E2E coverage: `e2e/mobile.spec.mjs` (3 tests — 375px overflow, 44px touch targets, 320px chrome visibility)

### Inspector Mobile (Shell.html lines 611-632)
- **≤768px**: Inspector becomes full-width slide-over sheet (`width: 100%`)
- Sub-panels also full-width

### Touch Targets
- Rail tabs: 44px floor at ≤480px, 28px compact on desktop (Rail.html lines 257-331)
- Inspector sheet controls: 44px close/back/full buttons (Shell.html lines 450-503)
- Sub-panel close: 44px (Shell.html lines 723-750)

---

## Concrete Problematic Areas & Required Fixes

### 1. Sidebar → Menu Overflow (Primary Architectural Gap)

**Current:** At ≤480px, the rail becomes a bottom tab bar with **all tabs visible** (Shell.html line 1049: `grid-template-areas: "rail"`). With 15+ dashboard tabs + 8 deployed tabs, this creates a horizontally scrolling tab bar or truncated tabs.

**Required:** Implement an **overflow menu pattern** for the sidebar on mobile:
- Bottom tab bar shows **only 4-5 primary tabs** (Dashboard, Trip Designer, Active Trip, Gear, Preferences)
- Remaining tabs accessible via a **☰ menu button** in the bottom bar (or floating action button)
- Menu opens a bottom sheet / modal with full tab list, grouped by category
- Persist user's "pinned" tab selection across sessions

**Files to modify:**
- `src/shell/chrome/Shell.html` — add overflow menu markup + CSS at ≤480px
- `src/shell/chrome/RailMounts.mjs` — `buildDashboardTabs()` / `buildDeployedTabs()` need mobile-aware tab list (primary vs. overflow)
- `src/shell/chrome/Rail.html` — bottom bar layout for mobile, overflow trigger button
- `src/shell/chrome/SidebarState.mjs` — add `td_sidebar_mobile_pinned` persistence key

---

### 2. Panel/Inspector Content — Stacked/Full-Screen Treatment Needed

The inspector becomes full-width at ≤768px, but **panel content** doesn't adapt. Complex panels need stacked layouts:

| Panel / View | Current Issue | Required Fix |
|-------------|---------------|--------------|
| **Trip Designer** (`js/views/trip-designer/`) | Dense form sections (Where/What/When/Conditions), side inspector, map preview — all side-by-side on desktop | At ≤480px: collapse to single column; form sections stacked; inspector becomes bottom sheet; map preview full-screen on tap |
| **Active Trip** (`src/views/ActiveTripView.mjs`) | Hero + briefing grid (6 cards) + side inspector; briefing cards are 2-col grid | At ≤480px: hero compact; briefing cards stacked 1-col; inspector bottom sheet |
| **Journal Full Widget** (`src/views/widgets/JournalFullWidget.mjs`) | 10-section TOC sidebar + content area; dense forms for each section | At ≤480px: TOC becomes bottom sheet / accordion; content stacked; quick-log chips 44px touch targets |
| **Gear Pack Full** (`src/views/widgets/GearPackFullWidget.mjs`) | Category checklist + side panel (distribution/hydration); dense item rows | At ≤480px: checklist stacked; side panel bottom sheet; item rows 44px min height |
| **Map Full Widget** (`src/views/widgets/MapFullWidget.mjs`) | Leaflet map + layer controls + route list side-by-side | At ≤480px: map full-screen; layer controls in bottom sheet; route list collapsible |
| **Preferences Panel** | Multi-tab form with dense controls | At ≤480px: tabs → accordion; form controls stacked 44px |

**Files to modify:** Each panel/widget needs a mobile media query in its CSS (or shared utility) to stack layouts at ≤480px.

---

### 3. Touch Target Gaps — Custom Controls Below 44px

**Mobile shell CSS only upgrades specific classes** (Rail.html line 28-47, _mobile-shell.css lines 28-47). Custom icon-only controls **without these classes** fall back to 28px (desktop compact) or smaller.

**Affected controls (grep for `icon-btn`, `header-btn`, `action-chip`, bare `button` without classes):**
- Trip Designer: density selector chips, activity intensity pills, custom activity picker
- Active Trip: stepper chips, confirm CTA, weather advisory chips
- Gear Pack: item row toggles (packed/worn), weight override inputs
- Journal: quick-log chips, section toggles, add-link/photo buttons
- Map: layer toggles, zoom controls, overlay pills
- Modals: close buttons, action footers

**Fix:** Add `.icon-btn` / `.action-chip` / `.tab-btn` classes to all interactive icon-only controls, OR extend mobile CSS to target `[role="button"]:has(> svg)`, `[role="button"]:has(> span[aria-hidden])` broadly.

---

### 4. Horizontal Overflow — Long Strings / Chips / Tables

**Shell passes at 375px** but individual widgets overflow:
- **Rail tab labels** (labels mode): Spanish strings like "Optimizador de Equipo" (19 chars) wrap or overflow 56px rail
- **Briefing cards** (Active Trip): Weather chips "Heavy rain · High winds · 12°C" overflow card width
- **Journal TOC**: Section labels "Adventure Crew & Morale" overflow sidebar
- **Gear Pack**: Item names "Ultralight Down Jacket (850 fill)" overflow row
- **Trip History**: Trip names "Pacific Crest Trail Section J" overflow card

**Fix:** 
- Add `text-overflow: ellipsis; white-space: nowrap; overflow: hidden` to constrained containers
- Use `min-width: 0` on flex children to allow shrinking
- Test at 320px with Spanish locale

---

### 5. Safe-Area Handling — Incomplete on Fixed Elements

**Current coverage:**
- ✅ `#shell-canvas` — padding via `_mobile-shell.css` lines 17-20
- ✅ `#shell-topbar` / `#shell-footer` — padding via Shell.html lines 1024-1030
- ✅ Bottom rail (≤480px) — inherits from canvas

**Missing safe-area on:**
- `.mobile-bottom-nav` (if wired) — needs `padding-bottom: env(safe-area-inset-bottom)` (has it at line 75)
- **Inspector sheet** (`.rail-sheet-panel`) — fixed `inset: 0` but content may sit under home indicator
- **Sub-panel overlay** (`.insp-subpanel-panel`) — same issue
- **Modals** (`.shared-modal-card`, `.modal-content`) — fixed position, no safe-area padding
- **Toasts / notifications** — bottom-fixed, need inset
- **Bottom sheets** (gear pack confirm, pitch guide) — need inset

**Fix:** Add `padding-bottom: env(safe-area-inset-bottom)` / `padding-left: env(safe-area-inset-left)` / `padding-right: env(safe-area-inset-right)` to all fixed-position overlay containers.

---

### 6. Z-Index / Gesture Conflicts — Maps + Bottom Bar + Inspector

**Current stack (Shell.html):**
- Shell: `z-index: 1`
- Auto-hide rail overlay: `z-index: 5000`
- Inspector sheet: `z-index: 9000`
- Sub-panel: `z-index: 9500`
- `.mobile-bottom-nav`: `z-index: 50` (if wired)

**Conflicts on mobile:**
1. Bottom tab bar (`z-index: 50`) vs. Inspector sheet (`z-index: 9000`) — inspector covers bar ✓
2. Leaflet map touch handlers vs. bottom bar touch — map captures gestures, bar may not receive taps
3. Auto-hide rail peek tab (`z-index: 4990`) vs. bottom bar — peek tab hidden on mobile ✓ (Shell.html line 1088)
4. Modal overlay (`z-index: 10000+`) vs. bottom bar — modal covers bar ✓

**Fix:** Ensure bottom nav (if added) has `z-index: 100` (above canvas, below sheets). Test Leaflet `tap` / `click` propagation with bottom bar present.

---

### 7. Mobile E2E Coverage — Only 3 Tests

**Current (`e2e/mobile.spec.mjs`):**
1. Rail becomes bottom bar, no horizontal overflow at 375px
2. Rail tabs ≥44px touch target
3. 320px viewport doesn't clip chrome

**Missing critical flows:**
- **Dashboard → Trip Designer → Create Trip → Active Trip** (full deploy flow)
- **Active Trip → Gear Pack → Confirm** (pack confirmation)
- **Active Trip → Journal → Add Moment** (field logging)
- **Trip Designer → Map → Pick Route** (map interaction)
- **Settings → Preferences → Save** (form interaction)
- **Offline → Online sync** (outbox replay)

**Required:** Add 5-6 tests covering top user journeys at 375px and 320px.

---

### 8. Bottom Nav Primitive — Exists But Unwired

**Code exists** in `_mobile-shell.css` lines 70-93 (`.mobile-bottom-nav`) but **never rendered** — no markup in Shell.html, no mount function.

**Required:** Either:
- **Option A:** Wire it as the mobile sidebar replacement (bottom tab bar with overflow menu)
- **Option B:** Remove it and use the rail-as-bottom-bar pattern (current Shell.html approach) + overflow menu

**Recommendation:** Option A — cleaner separation, matches PR-A13 intent, easier to extend.

---

## Summary: Priority Fix List

| Priority | Area | Effort | Files |
|----------|------|--------|-------|
| **P0** | Sidebar overflow menu | Medium | Shell.html, RailMounts.mjs, Rail.html, SidebarState.mjs |
| **P0** | Panel stacked layouts (Trip Designer, Active Trip, Journal, Gear Pack) | High (4-5 panels) | Each panel/widget CSS + mount logic |
| **P1** | Touch target audit + fix custom controls | Medium | Grep + add classes across widgets |
| **P1** | Horizontal overflow audit at 320px ES | Medium | Widget CSS + i18n dict review |
| **P1** | Safe-area on all fixed overlays | Low | Shell.html, Rail.html, modal CSS |
| **P2** | Mobile E2E: 5 critical flows | Medium | e2e/mobile.spec.mjs |
| **P2** | Wire bottom nav primitive (or remove) | Low | Shell.html, _mobile-shell.css |

---

## Testing Checklist

After fixes, verify at **320px / 375px / 414px** (Chrome DevTools device toolbar + real device):

- [ ] No horizontal scroll on any view
- [ ] All interactive elements ≥44×44px
- [ ] Sidebar accessible via overflow menu (not persistent rail)
- [ ] Inspector opens as full-screen sheet, content stacked
- [ ] Trip Designer forms usable (no overlapping, readable labels)
- [ ] Active Trip briefing cards stacked, hero compact
- [ ] Journal quick-log chips tappable, TOC accessible
- [ ] Gear Pack checklist rows 44px height
- [ ] Map full-screen, controls in bottom sheet
- [ ] Safe-area respected: no content under notch/home indicator
- [ ] Spanish locale renders without overflow
- [ ] E2E passes for 5 critical flows