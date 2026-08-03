# PR-R4.4 — Terminology & UX Consistency Audit

**Date:** 2026-08-03
**Scope:** Product language, navigation consistency, empty/loading/error states

---

## 1. Canonical Terminology

| Canonical Term | Definition | I18n Key Pattern | Status |
|---|---|---|---|
| **Gear Library** | All owned gear accessible across trips | `panel.gearCloset2.*` / `widget.title.gearCloset` | ⚠️ Inconsistent — see §2 |
| **Trip Pack** | Gear selected for a specific trip | (embedded in gear selection UI) | ✅ Implicit |
| **Pack Weight** | Total weight of selected trip gear | `widget.title.packWeight` | ✅ Consistent |
| **Trip History** | Completed trip logs and summaries | `widget.title.tripHistory` / `panel.history.title` | ✅ Consistent |
| **Saved Routes** | Reusable route plans | `widget.title.savedRoutes` / `panel.savedRoutes.*` | ✅ Consistent |
| **Crew** | Trip participants (explorers + partners) | `panel.crew.*` / `widget.title.crew` | ✅ Consistent |
| **Favourites** | Saved/bookmarked locations | `panel.favourites.*` | ✅ Consistent |
| **Discovery** | Search/browse new locations | `panel.discovery.*` | ✅ Consistent |
| **Briefing** | Pre-trip summary and readiness check | `panel.briefing.*` | ✅ Consistent |

---

## 2. Inconsistency: "Gear Library" vs "Gear Closet"

**Problem:** The roadmap canonical term is "Gear Library," but the i18n dictionary and UI predominantly use "Gear Closet."

| Location | Term Used | Context |
|---|---|---|
| `js/i18n-dict.mjs:115` | "Fill Your Gear Closet" | Onboarding wizard |
| `js/i18n-dict.mjs:421` | "Gear Closet" | Widget title |
| `js/i18n-dict.mjs:501` | "add gear in the Gear Closet" | Empty state |
| `js/i18n-dict.mjs:950` | "Gear Closet 2" | Panel title |
| `js/i18n-dict.mjs:955` | "your ultralight gear library" | Empty state description (uses BOTH terms) |
| `src/panels/GearClosetPanel.mjs` | File-level naming | Panel implementation |
| `src/components/gearClosetData.mjs` | File-level naming | Data module |
| `src/components/gearClosetDialogs.mjs` | File-level naming | Dialog module |

**Recommendation:** The product has already invested in "Gear Closet" branding (widget, panel, onboarding). Either:
- (A) Adopt "Gear Closet" as the canonical term (rename roadmap reference), or
- (B) Migrate all references to "Gear Library" (higher effort, risk of user confusion)

---

## 3. Placeholder / Stub Panels

| Location | Issue | Recommendation |
|---|---|---|
| `panel.map.gpxComing` | "GPX import coming soon" — stub feature | Either implement or remove the UI hint |
| No other placeholders found in i18n dict | — | Clean slate for non-stub navigation |

---

## 4. Landing → App Transition

**Current state:** The landing page (`Landing.html`) transitions to the workspace via login/signup. The loader tips provide content during the initial load.

**Assessment:** The transition is functional. No unexplained stubs or dead ends observed in the navigation flow.

---

## 5. Dashboard Empty States

**Widget empty states** are handled by the widget catalogue's per-widget empty state rendering. Key empty states observed:
- Gear Closet: "Start building your ultralight gear library..." — actionable (Import CSV, Load Defaults)
- Trip History: Shows empty state when no completed trips
- Favourites: Shows empty state when no saved locations

**Assessment:** Empty states are actionable and consistent with the widget pattern.

---

## 6. Panel Discoverability

All primary panels are accessible via:
- Rail navigation (icon + label)
- Widget cards on the dashboard
- Direct URL/deep-link (inspector slot)

No unexplained navigation items lead to stubs. The "GPX import coming soon" note is the only visible future-feature hint.

---

## 7. Recommendations

### Immediate (this PR):
- [x] Document canonical terminology
- [x] Identify "Gear Closet" vs "Gear Library" inconsistency
- [x] Audit placeholder/stub panels (1 found: GPX import)
- [x] Verify dashboard empty states are actionable

### Follow-up:
- [ ] Decide canonical term: "Gear Closet" or "Gear Library" — update roadmap accordingly
- [ ] Either implement GPX import or remove the "coming soon" hint
- [ ] Update i18n dict if canonical term changes
- [ ] Rename `GearClosetPanel.mjs` → `GearLibraryPanel.mjs` if adopting "Gear Library"
