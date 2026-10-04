# PR-R4.4 — Terminology & UX Consistency Audit

**Date:** 2026-08-05
**Scope:** Product language, navigation consistency, empty/loading/error states

---

## 1. Canonical Terminology

| Canonical Term | Definition | I18n Key Pattern | Status |
|---|---|---|---|
| **Gear Closet** | All owned gear accessible across trips | `panel.gearCloset2.*` / `widget.title.gearCloset` | ✅ Canonical product term |
| **Trip Pack** | Gear selected for a specific trip | (embedded in gear selection UI) | ✅ Implicit |
| **Pack Weight** | Total weight of selected trip gear | `widget.title.packWeight` | ✅ Consistent |
| **Trip History** | Completed trip logs and summaries | `widget.title.tripHistory` / `panel.history.title` | ✅ Consistent |
| **Saved Routes** | Reusable route plans | `widget.title.savedRoutes` / `panel.savedRoutes.*` | ✅ Consistent |
| **Crew** | Trip participants (explorers + partners) | `panel.crew.*` / `widget.title.crew` | ✅ Consistent |
| **Favourites** | Saved/bookmarked locations | `panel.favourites.*` | ✅ Consistent |
| **Discovery** | Search/browse new locations | `panel.discovery.*` | ✅ Consistent |
| **Briefing** | Pre-trip summary and readiness check | `panel.briefing.*` | ✅ Consistent |

---

## 2. Decision: "Gear Closet" is canonical

The product already uses "Gear Closet" in the widget, panel, onboarding, and user-facing actions. We adopt **Gear Closet** as the canonical product term. Internal filenames and API identifiers containing `Library` remain unchanged for compatibility; user-facing copy should use Gear Closet.

| Location | Term Used | Context |
|---|---|---|
| `js/i18n-dict.mjs` | "Creating Your Starter Gear" (wizard step 2, 2026-08: the welcome dialog now generates a starter Gear Closet instead of offering import options) | Onboarding wizard |
| `js/i18n-dict.mjs:421` | "Gear Closet" | Widget title |
| `js/i18n-dict.mjs:501` | "add gear in the Gear Closet" | Empty state |
| `js/i18n-dict.mjs:950` | "Gear Closet 2" | Panel title |
| `js/i18n-dict.mjs:955` | "your ultralight gear library" | Empty state description (uses BOTH terms) |
| `src/panels/GearClosetPanel.mjs` | File-level naming | Panel implementation |
| `src/components/gearClosetData.mjs` | File-level naming | Data module |
| `src/components/gearClosetDialogs.mjs` | File-level naming | Dialog module |

**Decision:** Adopt "Gear Closet". Do not rename implementation files or API identifiers as part of this terminology decision.

---

## 3. Placeholder / Stub Panels

| Location | Issue | Recommendation |
|---|---|---|
| `panel.map.gpxComing` | Dormant "GPX import coming soon" translation | ✅ Removed; no active UI caller |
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

No unexplained navigation items lead to stubs. The dormant GPX translation was removed because no active UI caller exists.

---

## 7. Recommendations

### Immediate (this PR):
- [x] Document canonical terminology
- [x] Identify "Gear Closet" vs "Gear Library" inconsistency
- [x] Audit placeholder/stub panels (1 found: GPX import)
- [x] Verify dashboard empty states are actionable

### Follow-up:
- [x] Decide canonical term: **Gear Closet** — documented above and in the remediation roadmap
- [x] Remove the dormant GPX "coming soon" hint and unused translations
- [x] Keep implementation filenames/API identifiers unchanged for compatibility
- [ ] Quick-trip flow remains deferred pending dedicated UX design
