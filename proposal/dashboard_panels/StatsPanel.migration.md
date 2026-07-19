# StatsPanel — Migration Companion (current → data-driven design)

> `src/panels/StatsPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`StatsPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the user's merged **Lifetime Stats** + **Achievements** in two
modes:

- **Condensed** (`.sheet-condensed`): a 3-up `.mini-stats` grid (Trips / Distance
  / Avg base), an achievement-progress donut (`.mini-donut`) with level + earned
  count, a "Recent Badges" strip (first 6 `.ach` tiles), and a "Next milestone"
  block of two progress bars (`.bar-row` / `.bar-track` / `.bar-fill`).
- **Full-only** (`.sheet-full-only`): a `.db-ring` hero (trips count + level +
  earned/total), a 2-col `.up-grid` with `.up-section` blocks for **Lifetime
  Stats** (`.stat-row` rows), **Milestones** (the two progress bars), and
  **Achievements** (full `.ach-grid` of all 12 badges). This block is hidden in
  condensed/drawer mode.

There is no footer CTA and no `designingContext` bar (unlike FavouritesPanel);
the panel is purely read-only display. Clicking data has no side effect.

## 2. Current data source (the part that changes)

Two reads, both defensive (`try/catch`, never throws):

- `_readStats()` (lines 22–41) reads **`window.UserStatsRepository.get()`** —
  the P2.6 canonical repository (`src/repositories/UserStatsRepository.mjs`).
  Returns a single aggregate stats object. Shape (from `UserStatsRepository.mjs:14-24,253-268`):
  ```
  {
    tripsCount: number,        // total non-draft logged trips
    totalKm: number,           // alias totalDistance (see below)
    totalDistance: number,     // sum of all trip distances (km)
    totalElevation: number,    // sum of all elevation gains (m)
    longestTripKm: number,     // alias longestTrip
    longestTrip: number,       // single longest trip by distance (km)
    longestTripDays: number,
    avgBaseWeight: number,     // mean base pack weight (kg)
    activeSince: string|null,  // ISO date of first logged trip
    level: string,             // Scout|Pathfinder|Pioneer|Trailblazer|Legend
    trendDistance: number,
    trendElevation: number,
    trendLongest: number,
    trendWeight: number,
  }
  ```
  **Field-name mismatch to flag:** `_readStats()` / `_buildHtml()` use
  `stats.totalDistance`, `stats.longestTrip`, `stats.avgBaseWeight`,
  `stats.activeSince`, `stats.level` — all present on the real repository shape
  (aliases `totalDistance`/`longestTrip` exist, `UserStatsRepository.mjs:256,259`).
  The fallback object (lines 29–40) omits `totalKm`/`longestTripKm`/`longestTripDays`
  and `trend*`, but does include `totalDistance`, `longestTrip`, `avgBaseWeight`,
  `activeSince`, `level`, `trendDistance`, `trendElevation`, `trendWeight` — so the
  panel's read keys resolve. `trendLongest` is absent from both the fallback and
  the panel's reads; the panel never uses it.
- `_readAchievements()` (lines 43–51) reads **`window.AchievementRepository.getAll()`**
  — the P2.7 canonical repository (`src/repositories/AchievementRepository.mjs`).
  Returns a frozen **array** of 12 badge objects. Shape (from `AchievementRepository.mjs:14-18`):
  ```
  [
    { id: string, emoji: string, titleKey: string, earned: boolean, earnedAt: string|null },
    ...  // 12 total, ordered by BADGE_RULES
  ]
  ```
  The panel synthesizes `earnedCount` / `totalCount` / `percent` (lines 57–62) and
  renders `earned` badges with `b.emoji`, `locked` badges as `🔒`.

Both reads are defensive (`try/catch`, never throws). On miss each returns a safe
default (zero stats / empty-or-zero badges).

## 3. Mount contract (keep as-is)

Exposed on `window.StatsPanel` (line 181):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires events
  unmount(),                // no-op (layout lives on inner body, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('stats'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the returned
`_buildHtml` string (lines 67, 116) so the flex-column layout still works and
`InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no style leak to
sibling panels. **Note:** the current `_buildHtml` emits the `.sheet-condensed` /
`.sheet-full-only` blocks but, like FavouritesPanel, is **not** itself wrapped in
a `.rail-sheet` chrome — the shell supplies that wrapper (see §4.3).

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`StatsPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,0.08)` in the
donut `conic-gradient`, line 74; explicit `padding`/`font-size` literals) and has
**no hover/focus states on stat tiles/bars, no `.rail-sheet` chrome of its own,
and no design tokens for the surfaces it paints**. The migration must bring the
panel in line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--accent-blue)`,
  `var(--warning, #fbbf24)`, `var(--bg-mid)`, `var(--bg-dark)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.
- Note the `.mini-donut` ring (line 74) currently uses `rgba(255,255,255,0.08)`
  for the track and a literal `--warning` fallback (`#fbbf24`); align the track to
  `var(--border)` (or the `0.06` track token) to match `.bar-track` (§4.4).

### 4.2 Condensed mini-stats grid (`.mini-stats` / `.mini-stat`)
Mockup `dashboard_mockup.html:693-696`:
- Grid/gap: `.mini-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }`
- Card: `background: rgba(15,23,42,0.4); border: 1px solid rgba(255,255,255,0.06);
  border-radius: 10px; padding: 10px 8px; text-align: center;`
- Value `.mini-stat .v`: `font-family:'Outfit'; font-weight:850; font-size:18px;
  color: var(--accent); line-height:1;`
- Label `.mini-stat .l`: `font-size:8.5px; color: var(--text-tertiary);
  text-transform:uppercase; letter-spacing:0.6px; margin-top:5px; font-weight:700;`
- The `.mjs` builds the same three cells (lines 69–71) but inlines `km`/`kg`
  units as `<span style="font-size:10px;color:var(--text-tertiary);">` — keep that
  inline unit span but prefer `var(--text-tertiary)` (already used; good).

### 4.3 Drawer chrome (`.rail-sheet`) — supplied by the shell, not the panel
Mockup `dashboard_mockup.html:640-675`: the inspector drawer uses a `.rail-sheet`
wrapper with:
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates on
  `.rail-sheet.fullscreen`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default (`dashboard_mockup.html:673`).
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }` (line 674).
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }` (line 675).
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but relies on the shell to wrap them in `.rail-sheet`. Migration must NOT add its
  own `.rail-sheet` wrapper (would double-chrome); only ensure its inner blocks
  carry the exact `.sheet-condensed` / `.sheet-full-only` class names so the
  shell's CSS switch works. The full-only block (lines 116–156) is the destination
  of the shell's fullscreen toggle.

### 4.4 Progress bars (`.bar-row` / `.bar-track` / `.bar-fill`)
Mockup `dashboard_mockup.html:685-689`:
- `.bar-track { height:8px; border-radius:99px; background: rgba(255,255,255,0.06);
  overflow:hidden; }`
- `.bar-fill { height:100%; border-radius:99px; background: linear-gradient(90deg,
  var(--accent) 0%, var(--accent-blue) 100%); }`
- Modifier `.bar-fill.w` (warm): `background: linear-gradient(90deg, #f59e0b,
  #ef4444);` — the milestones block uses `.bar-fill w` (lines 108, 136) which maps
  to this warm gradient (good).
- The `.mjs` sets `style="width:<pct>%"` inline on `.bar-fill` (lines 108, 113,
  136, 137) — keep inline width (it is data-driven) but drop any literal bg in
  favor of the `.bar-fill` / `.bar-fill.w` classes.

### 4.5 Achievement donut (`.mini-donut`) + badge strips/grid
Donut: `dashboard_mockup.html:714-718` — `width:88px; height:88px` (the `.mjs`
shrinks to `64px`, line 74; keep 64px as a condensed-drawer variant but document
the 88px desktop size), `::after` inner cutout uses `background: var(--bg-mid)`
(line 715). The `.mjs` paints the ring with a `conic-gradient` inline (line 74) —
keep `conic-gradient` but source the track color from `var(--border)`/token, and
the fill from `var(--warning, #fbbf24)` (already). Add the `::after` cutout so the
center reads as a ring, not a pie, matching the mockup.
Badge strip `.ach-badge-strip` (lines 731–732): `.ach { aspect-ratio:1; width:40px;
border-radius:10px; font-size:18px; }`. Full grid `.ach-grid` (user_profile_mockup.html:115):
`display:grid; grid-template-columns:repeat(4,1fr); gap:8px;` with `.ach` base
(`user_profile_mockup.html:116-124`): `aspect-ratio:1; border-radius:12px;
background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06);
transition:all 0.15s ease;` + `.ach.earned` warm gradient glow (line 122) +
`.ach.locked { opacity:0.4 }` (line 123) + `.ach:hover { transform:scale(1.05); }`
(line 124). **Gap — currently MISSING in .mjs:** the `.mjs` emits bare
`<div class="ach earned">` / `<div class="ach locked">` tiles (lines 90–93,
148–151) with **no hover transform, no earned gradient, no locked opacity, no
`transition`** — these must be added so the badges match the mockup.

### 4.6 Stat rows (`.stat-row`) — full-only + profile reference
Mockup `dashboard_mockup.html:447-452` and `user_profile_mockup.html:108-114`:
- `.stat-row { display:flex; align-items:baseline; justify-content:space-between;
  padding:6px 0; border-bottom:1px dashed rgba(255,255,255,0.05); }`
- `.stat-row:last-child { border-bottom:none; }`
- `.stat-row .lbl { font-size:11px; color:var(--text-secondary); font-weight:600; }`
- `.stat-row .val { font-family:'Outfit'; font-weight:850; font-size:16px;
  color:var(--text-primary); }`
- `.stat-row .val .u { font-size:11px; color:var(--text-secondary); font-weight:700;
  margin-left:2px; }`
- `.stat-row .trend` (user_profile_mockup.html:113-114): `font-size:10px;
  font-weight:800; letter-spacing:0.6px; text-transform:uppercase; margin-left:8px;`
  + `.trend.up { color:var(--success); }`. The `.mjs` full-only block builds the
  same `.stat-row` rows (lines 127–132) but **omits the `.trend` up/down indicator**
  even though `UserStatsRepository` exposes `trendDistance`/`trendElevation`/
  `trendWeight` — consider surfacing `trendDistance` on the Total distance row
  (gap, optional enhancement; not a regression blocker).

### 4.7 Up-section / up-grid (`.up-grid` / `.up-section`)
Mockup `dashboard_mockup.html:882-886` and `panels_overview_mockup.html:385-389`:
- `.up-grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }`
  (1 col under 720px, `dashboard_mockup.html:905`).
- `.up-section { background:rgba(15,23,42,0.4); border:1px solid
  rgba(255,255,255,0.06); border-radius:14px; padding:16px; }`
- `.up-section-h { display:flex; align-items:center; justify-content:space-between;
  margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid
  rgba(255,255,255,0.04); }`
- `.up-section-title { font-family:'Outfit'; font-weight:800; font-size:13px;
  color:var(--text-primary); display:flex; align-items:center; gap:8px; }`
- `.up-section-action { font-size:10px; color:var(--accent); text-transform:uppercase;
  letter-spacing:0.6px; font-weight:800; cursor:pointer; }`
- The `.mjs` mirrors these (lines 124–141) but inlines `background`/`border`/
  `border-radius`/`padding` instead of using the `.up-section` class — keep the
  class and drop the inline surface styles to stay token-driven.

### 4.8 Accessibility (from AGENTS.md §3/§6)
- Badge tiles are `<div>` with `role="listitem"` + `aria-label` (`<id> earned|locked`)
  — already correct in the full grid (lines 148–151); the condensed strip (lines
  90–93) uses only `title=`, not `aria-label` — add `aria-label` for parity.
- Drawer open/close driven by `inspector-open` class on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close (shell-owned; panel must not break it).
- Target sizing: 44×44px minimum hit area — the 40px `.ach` strip tiles (§4.5) fall
  slightly short; bump to 44px or wrap in a 44px hit area to satisfy WCAG 2.5.5.
- The donut center number (`.dv`) is decorative text not announced — acceptable as
  the surrounding "`<earnedCount>` of `<totalCount>`" text (lines 79, 121, 141)
  carries the meaning.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `UserStatsRepository` / `AchievementRepository` at mount time.

### 5.1 Replace the data read
- Delete the `UserStatsRepository` + `AchievementRepository` direct calls in
  `_readStats()` / `_readAchievements()`.
- New `_readStats()` returns `window.appDataStore.getStats()` (the store surfaces
  the `UserStatsRepository.get()` aggregate — same object shape as §2). Keep the
  same defensive fallback (zero stats) for when the store is absent.
- New `_readAchievements()` returns `window.appDataStore.getAchievements()` (the
  store surfaces `AchievementRepository.getAll()` — same 12-badge array). Keep the
  empty-array fallback.
- The store must populate both during `preloadAppData()` by calling
  `UserStatsRepository.get()` once and `AchievementRepository.getAll()` once. The
  panel no longer owns those fetches.

### 5.2 Keep everything else identical
- Markup builder `_buildHtml` (53) — **unchanged logic**; it already renders purely
  from `stats` + `badges`. Swapping the source is invisible *except* for the §4
  token/hover/chrome polish which MUST be applied in the same pass.
- Event wiring — none panel-owned (read-only); the only behavior is the
  shell-driven fullscreen toggle acting on `.sheet-condensed`/`.sheet-full-only`.
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged** class names.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's stats/achievements change (new trip logged, badge recomputed),
  the store's `subscribe()` should call the panel's `refresh()` if it is the
  currently mounted inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels). Apply §4 token/hover polish
  **inside** the existing inline-style approach or via the shared `.rail-sheet` /
  dashboard CSS classes — do not introduce a new stylesheet.
- Do NOT synthesize stats or badges (the `_readStats`/`_readAchievements` "never
  fake" rule stays — the store carries real aggregates + earned-states from the
  repositories).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT add a `.rail-sheet` wrapper inside `_buildHtml` — the shell owns that
  chrome; the panel only emits `.sheet-condensed` / `.sheet-full-only`.

## 6. Acceptance for the migration

- [ ] `_readStats()` / `_readAchievements()` read from `window.appDataStore`
  (`getStats()` / `getAchievements()`); no `UserStatsRepository` /
  `AchievementRepository` calls remain in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches stats + achievements once (via
  `UserStatsRepository.get()` + `AchievementRepository.getAll()`).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba for surfaces/track),
  `.ach` hover/earned/locked states present, donut uses `var(--bg-mid)` cutout +
  token track, `.bar-fill`/`.bar-fill.w` classes applied, `.up-section` / `.stat-row`
  classes applied.
- [ ] Rendered markup byte-for-byte equivalent for the same input data (excluding
  the added hover/transition/a11y attributes).
- [ ] Condensed→fullscreen switch still works via the shell's `.rail-sheet` wrapper
  acting on `.sheet-condensed` / `.sheet-full-only`.
- [ ] `panel-content.tests.js` (StatsPanel) still passes; add a store-backed test
  asserting the panel renders from `appDataStore.getStats()` /
  `appDataStore.getAchievements()`.

## 7. Cross-references
- Repository: `src/repositories/UserStatsRepository.mjs` (`.get()` aggregate shape
  documented at lines 14–24, 253–268)
- Repository: `src/repositories/AchievementRepository.mjs` (`.getAll()` 12-badge
  array shape documented at lines 14–18)
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (mini-stats, bar-track,
  mini-donut, ach-badge-strip, up-grid/up-section, rail-sheet chrome),
  `proposal/user_profile_mockup.html` (stat-row, ach-grid, earned/locked/hover),
  `proposal/panels_overview_mockup.html` (up-grid/up-section tokens, stat-tile).
