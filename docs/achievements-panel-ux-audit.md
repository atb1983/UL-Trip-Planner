# Achievements Panel — UI/UX Audit

**Date:** 2026-08-27  
**Scope:** `src/panels/AchievementsPanel.mjs`, `src/views/widgets/AchievementsFullWidget.mjs`, `src/views/widgets/AchievementsWidget.mjs`, `src/repositories/AchievementRepository.mjs`  
**Related:** `docs/trail-features-completeness-audit.md`

---

## 1  Files reviewed

| File | Role | Lines |
|---|---|---|
| `src/panels/AchievementsPanel.mjs` | Primary inspector panel — condensed hero + full cards/grid/list views, search, filters, detail subpanel | 590 |
| `src/views/widgets/AchievementsFullWidget.mjs` | Full inspector widget stub — bound badge grid with progress ring | 127 |
| `src/views/widgets/AchievementsWidget.mjs` | Dashboard widget — compact donut, next-unlock, mini preview | 379 |
| `src/repositories/AchievementRepository.mjs` | Data layer — 18 badge rules, earned-state computation, localStorage cache, async refresh | 737 |

---

## 2  Current strengths

- **Clean data contract**: `AchievementRepository` is the single source of truth. `computeFromLogs()` is pure and testable; `getAll()` falls back through MongoDB cache → localStorage → zero badges.
- **Rich badge model**: 18 badges across 7 categories (milestone, distance, elevation, gear, weather, social, time) with thresholds, earned timestamps, and descriptions.
- **Three view modes**: cards, grid, and list in the full panel; search, category filter chips, and unlocked-only toggle.
- **Progress signaling**: conic donut ring, tier label, nearest-unlock tracker with percentage.
- **Accessibility basics**: `role="button" tabindex="0"` on grid/list items, `role="progressbar"` on next-unlock track, `aria-label` on key controls, `prefers-reduced-motion` respected in widget CSS.
- **Keyboard support**: grid cards and list rows handle Enter/Space; flow cards do not (see `M4`).

---

## 3  Issues

### 3.1  Critical

| # | Issue | Evidence |
|---|---|---|
| C1 | **Full inspector widget is non-interactive** — `AchievementsFullWidget.mjs` renders a static grid with no click handlers, no detail subpanel, no search, no filter, no view toggle. It is a reskin, not a functional replacement for the panel. | `AchievementsFullWidget.mjs:26-90`, `92-116` |
| C2 | **Inline styles dominate** — both `AchievementsFullWidget.mjs` and `AchievementsWidget.mjs` use massive inline `style=` attributes for layout, colors, and typography instead of shared CSS classes. This bypasses the design-token system and makes responsive changes fragile. | `AchievementsFullWidget.mjs:29,46-48,64-89`; `AchievementsWidget.mjs:171-203` |
| C3 | **`unmount()` is a no-op** — `AchievementsPanel.mjs:577` defines `unmount` as an empty function. It does not remove the event listeners attached in `mount()` (`refreshBtn`, view toggles, search, filter chips, badge cards/rows), causing leaks on panel re-mount. | `AchievementsPanel.mjs:404-575`, `577` |

### 3.2  Medium

| # | Issue | Evidence |
|---|---|---|
| M1 | **Duplicated progress computation** — both `AchievementsPanel.mjs` and `AchievementsWidget.mjs` independently compute `earnedCount`, `percent`, `nearestUnlock`, `level`, and `catMeta`. Drift risk if `AchievementRepository` shape changes. | `AchievementsPanel.mjs:199-254`; `AchievementsWidget.mjs:269-296` |
| M2 | **Flow cards lack keyboard handlers** — `.ach-flow-card` elements get `role="button" tabindex="0"` but only a `click` listener. Grid cards and list rows have Enter/Space handlers; flow cards do not. | `AchievementsPanel.mjs:539-547` vs `549-564` |
| M3 | **Search uses `textContent` for matching** — `filterBadges()` lowercases the entire element text (`AchievementsPanel.mjs:484`) instead of matching against structured badge name/desc/cat fields. This produces false positives/negatives when emoji, category tags, or status labels are present. | `AchievementsPanel.mjs:477-493` |
| M4 | **Full widget ignores category metadata** — `AchievementsFullWidget.mjs` renders all badges in a flat grid. `AchievementRepository` exposes categories and counts, and the panel shows category chips, but the full widget has no category segmentation. | `AchievementsFullWidget.mjs:26-90`; `AchievementRepository.mjs:220-239` |
| M5 | **No next-unlock progress in full widget** — the full widget shows overall percent but not the nearest-unlock name, remaining count, or progress bar that the panel and dashboard widget both provide. | `AchievementsFullWidget.mjs:64-89`; `AchievementsPanel.mjs:273-304`; `AchievementsWidget.mjs:282-296` |
| M6 | **i18n fallback is inconsistent** — `AchievementsFullWidget.mjs` uses a local `_t()` that reads `window.i18nDict` directly (`AchievementsFullWidget.mjs:11-19`), while `AchievementsPanel.mjs` uses `S.t()` via `_sharedPanel` (`AchievementsPanel.mjs:21-32`). Both miss the established interpolation helper. | `AchievementsFullWidget.mjs:11-19`; `AchievementsPanel.mjs:21-32` |
| M7 | **Toast copy uses naive string replace** — `_t('panel.stats.badgeSelected', 'Badge selected: {name}').replace('{name}', name)` (`AchievementsPanel.mjs:533`) instead of the project's interpolation helper. Breaks for translated strings with different word order. | `AchievementsPanel.mjs:528-536` |

### 3.3  Low

| # | Issue | Evidence |
|---|---|---|
| L1 | **Empty-state copy is hardcoded** — `AchievementsFullWidget.mjs:56-62` uses hardcoded English strings with no i18n keys. | `AchievementsFullWidget.mjs:56-62` |
| L2 | **Fixed 3-column grid** — `AchievementsFullWidget.mjs:29` uses `grid-template-columns:repeat(3,1fr)` with no responsive breakpoint. Long badge names truncate aggressively on narrow viewports. | `AchievementsFullWidget.mjs:29,48` |
| L3 | **Redundant `_t()` definition** — `AchievementsWidget.mjs:232-239` redefines `_t()` after `buildHtmlLegacy()` already used it. Dead code path; `buildHtmlLegacy` is never called from the exported surface. | `AchievementsWidget.mjs:103-230`, `232-239` |
| L4 | **`applyAchView` duplicates viewMode read** — `AchievementsPanel.mjs:462-468` re-reads `td_achievements_view` from localStorage even though it was already read at lines 309-314 in `_buildHtml`. | `AchievementsPanel.mjs:309-314`, `462-468` |
| L5 | **No `aria-live` for filtered results** — when search or category filter changes, screen-reader users get no announcement of result count changes. | `AchievementsPanel.mjs:477-493` |

---

## 4  Recommended additions

| Priority | Feature | Rationale | Suggested location |
|---|---|---|---|
| P1 | **Interactable full widget** — wire badge clicks in `AchievementsFullWidget.mjs` to open the same detail subpanel as the panel. Add keyboard handlers. | The full widget is currently decorative; users opening it cannot inspect badges. | `AchievementsFullWidget.mjs` |
| P1 | **Search + filter in full widget** — add search input and category filter chips to the full widget, matching the panel’s toolbar. | Full widget is the "full" experience but lacks the panel’s refinement tools. | `AchievementsFullWidget.mjs` |
| P1 | **Next-unlock progress in full widget** — show nearest badge name, remaining count, and progress bar. | Motivational signal is missing from the full view; present in both panel and dashboard widget. | `AchievementsFullWidget.mjs` |
| P2 | **Share / export badge summary** — add a share button that exports earned badges as an image or text summary. | Social/weather/social butterflies want to share progress; currently only trip logs have export. | `AchievementsPanel.mjs` |
| P2 | **Badge detail modal with criteria timeline** — show which trip unlocked the badge, with a mini timeline of relevant trips. | Current detail subpanel shows status + description only. Context about *which trip* earned it is missing. | `AchievementsPanel.mjs:126-172` |
| P2 | **Category progress rings** — per-category donut showing completion % (e.g., 3/5 distance badges). | Users see overall percent but not which categories they are close to completing. | `AchievementsPanel.mjs` full view |
| P3 | **Achievement streak / rarity indicators** — show how many users have earned each badge (requires server-side aggregation). | Adds prestige and helps users prioritize rare badges. | `AchievementRepository.mjs` + UI |
| P3 | **Badge collection goals** — let users set custom goals like "Earn 3 distance badges this season" with a countdown. | Extends static badge tracking into active goal-setting. | New feature module |

---

## 5  Recommended removals / reductions

| Priority | Feature | Rationale | Suggested action |
|---|---|---|---|
| P1 | **Inline styles in widget/full-widget markup** | Bypasses design tokens, makes responsive changes fragile, duplicates CSS that should live in `StatsPanel.css` or a shared `AchievementsWidget.css`. | Extract inline styles to CSS classes; use existing `stats-badge-card`, `aw-next`, etc. |
| P1 | **Empty `unmount()`** | Event listeners attached in `mount()` are never removed, leaking on re-mount. | Implement `unmount()` to remove listeners, or use delegated listeners on the panel root. |
| P1 | **Duplicated progress logic** | `earnedCount`/`percent`/`nearest` are computed in both panel and widget. If `AchievementRepository` shape changes, both must be updated. | Extract a `computeAchievementProgress(badges, stats)` helper shared by panel and widget, or have both call `AchievementRepository` enrichment. |
| P2 | **`buildHtmlLegacy()` in widget** | `AchievementsWidget.mjs:103-230` defines `buildHtmlLegacy` which is never called by the exported `mount/refresh` surface. Dead code. | Remove `buildHtmlLegacy` and its supporting `_t` redefinition at line 232. |
| P2 | **Naive i18n fallback in full widget** | `AchievementsFullWidget.mjs:11-19` reimplements `_t()` instead of using the shared `_sharedPanel.S.t()` or the project's interpolation helper. | Replace with `S.t()` or a shared `_t` that supports `{var}` interpolation. |
| P2 | **Hardcoded empty-state strings** | `AchievementsFullWidget.mjs:56-62` uses hardcoded English. | Move to `i18n-dict.mjs` EN+ES entries. |
| P3 | **Redundant localStorage viewMode read** | `AchievementsPanel.mjs:462-468` re-reads `td_achievements_view` after `_buildHtml` already read it. | Remove the duplicate read; pass `viewMode` through `props` or closure. |

---

## 6  Priority fix list

| Priority | Fix | File / Line |
|---|---|---|
| P0 | **Implement `unmount()`** — remove refresh, view toggle, search, filter, and badge-card listeners. | `AchievementsPanel.mjs:577` |
| P0 | **Add keyboard handlers to flow cards** — match grid/list Enter/Space parity. | `AchievementsPanel.mjs:539-547` |
| P0 | **Wire full widget clicks** — open badge detail subpanel on badge click. | `AchievementsFullWidget.mjs:92-116` |
| P1 | **Extract inline styles to CSS** — move `AchievementsFullWidget.mjs` and `AchievementsWidget.mjs` inline styles into shared CSS classes in `StatsPanel.css` or a new `AchievementsWidget.css`. | `AchievementsFullWidget.mjs`, `AchievementsWidget.mjs` |
| P1 | **Add search + filter + view toggle to full widget** — match panel toolbar functionality. | `AchievementsFullWidget.mjs` |
| P1 | **Add next-unlock progress to full widget** — nearest badge name, remaining count, progress bar. | `AchievementsFullWidget.mjs` |
| P1 | **Fix search matching** — match against `badge.name`, `badge.desc`, `badge.cat` instead of `textContent`. | `AchievementsPanel.mjs:477-493` |
| P1 | **Replace naive i18n in full widget** — use `S.t()` or shared interpolation helper. | `AchievementsFullWidget.mjs:11-19`, `53-85` |
| P2 | **Remove `buildHtmlLegacy` dead code** — delete lines 103-230 and the redundant `_t` at line 232 in `AchievementsWidget.mjs`. | `AchievementsWidget.mjs:103-239` |
| P2 | **Add `aria-live` for filter results** — announce result count when search/filter changes. | `AchievementsPanel.mjs:477-493` |
| P2 | **Extract shared progress helper** — deduplicate `earnedCount`/`percent`/`nearest` computation. | `AchievementsPanel.mjs`, `AchievementsWidget.mjs` |
| P3 | **Add EN+ES i18n for full widget empty state** — `AchievementsFullWidget.mjs:56-62`. | `js/i18n-dict.mjs` |
| P3 | **Responsive grid in full widget** — add breakpoint for 2 columns below 360px. | `AchievementsFullWidget.mjs:29` |

---

## 7  Summary

The Achievements surface is **data-correct and visually rich**, but the full inspector widget is a **non-interactive reskin** and the panel leaks listeners on re-mount. The highest-value work is wiring the full widget to real data and interactions, fixing the empty `unmount()`, and extracting inline styles into shared CSS so the achievement family renders consistently and responsively.
