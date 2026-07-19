# LunarForecastPanel — Migration Companion (current → data-driven design)

> `src/panels/LunarForecastPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed lunar data
> instead of recomputing the phase per mount.

## 1. What the panel is

`LunarForecastPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the **lunar phase forecast** — current moon phase, illumination
percentage, and the next full moon — in two modes:

- **Condensed** (`.sheet-condensed`): 🌙 header block ("Lunar Forecast" title +
  "Moon phases and events" subtitle) + up to 3 phase rows (Phase / Illumination /
  Next Full Moon) + an "Open Full Forecast" CTA button.
- **Full-only** (`.sheet-full-only`): the same header re-titled "Full lunar view —
  expanded mode", all phase rows (not capped at 3), and an explanatory paragraph
  pointing at the full lunar calendar (phase diagrams, moonrise/moonset,
  eclipses, dark-sky windows). This block is hidden in condensed/drawer mode.

Clicking "Open Full Forecast" calls `window.globalOpenLunarForecastInline()`
(the real full-view opener; the previous `globalShowPanel('lunar')` fallback was a
self-loop and is dead code in production — see `LunarForecastPanel.mjs:120-128`).

## 2. Current data source (the part that changes)

There is **no external data read** — the panel **recomputes the moon phase inline**
inside `_lunarForecastPanelBuildBodyHtml()` (lines 28–58) on every mount:

1. **Current phase + illumination** (lines 32–43): anchors to a hardcoded reference
   new moon `2024-01-11T11:57:00Z`, divides elapsed time by the synodic month
   (`29.53059` days), rounds `frac * 8` into an 8-name phase table, and derives
   illumination as `(1 - cos(2π·frac)) / 2 · 100`.
2. **Next full moon** (lines 47–57): same synodic-cycle math, picks the next
   half-cycle boundary, formats as `"<Mon> <day>"`.

The computed values are pushed into a `rows` array shaped as:

```
[ ['🌑 Phase', <phaseName:string>],
  ['💡 Illumination', '<pct>%'],
  ['🌕 Next Full Moon', '<Mon> <day>'] ]
```

Both blocks are wrapped in `try/catch` (never throws; on failure `rows` is empty
and the panel renders a "Lunar data unavailable." placeholder, lines 73–76 /
99–104). This inline math is a **standalone re-derivation** — it does not read the
canonical `LunarPhasePresenter.getLunarForecastData()`
(`src/presenters/LunarPhasePresenter.mjs:78`) nor `AstroEvaluator`, and it ignores
the active location entirely (no moonrise/moonset, no dark-sky windows).

## 3. Mount contract (keep as-is)

Exposed on `window.LunarForecastPanel` (line 145):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _lunarForecastPanelBuildBodyHtml(props), wires CTA
  unmount(),                // no-op (layout lives on the inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('lunar'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the inner body
markup returned by `_lunarForecastPanelBuildBodyHtml()` so the drawer layout still
works and `InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no style
leak to sibling panels. `mount()` (114) is the only place that touches the DOM;
`getContent()` (141) returns the same string with no DOM mutation.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`LunarForecastPanel.mjs` hardcodes raw inline styles (e.g. `color:#f8fafc`,
`color:#94a3b8`, `border-bottom:1px solid rgba(255,255,255,.04)`,
`rgba(6,182,212,.08)`) and has **no hover/focus states, no `.rail-sheet` chrome,
no `.lunar-*` classes, and no design tokens**. It also renders none of the mockup's
signature lunar visualizations (phase-tinted calendar strip, dark-sky callouts).
The migration must bring the panel in line with the mockup's design system, not
just rewire the data.

### 4.1 Design tokens (use these, not raw hex/rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces & text: `var(--border)`, `var(--border-strong)`, `var(--bg-mid)`,
  `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`,
  `var(--accent)`, `var(--accent-blue)`, `var(--success)`.
- The panel currently inlines `#f8fafc` (→ `--text-primary`), `#94a3b8`
  (→ `--text-secondary`), and `#06b6d4` (→ `--accent`). Reference the tokens so the
  panel follows the app theme automatically.

### 4.2 Current-phase card (`.lunar-current`)
Mockup `dashboard_mockup.html:1113-1118` (and identical
`panels_overview_mockup.html:202-207`):
- Card: `padding:18px; border-radius:14px;
  background:linear-gradient(135deg, rgba(6,182,212,0.15), rgba(139,92,246,0.15));
  border:1px solid rgba(6,182,212,0.3); display:flex; gap:18px;
  align-items:center; flex-wrap:wrap;`
- Icon: `.lunar-current-icon { font-size:44px; }` (the .mjs uses a bare 22px 🌙 —
  a deviation; the mockup uses a large phase glyph like 🌖).
- Phase text: `.lunar-current-phase { font-family:'Outfit'; font-weight:800;
  font-size:18px; color:#f8fafc; }` (e.g. `"Waning Gibbous · 72%"`).
- Meta: `.lunar-current-meta { font-size:11px; color:#94a3b8; margin-top:4px; }`
  and `.lunar-current-meta.hint { color:#06b6d4; font-weight:600; }` (the accent
  "✓ Good for night hiking" line). The current .mjs has no meta/hint line at all.

### 4.3 Phase calendar strip (`.lunar-strip` / `.lunar-cell`) — MISSING in the panel
Mockup `dashboard_mockup.html:1119-1129`, full strip markup
`dashboard_mockup.html:3541-3561` (`panels_overview_mockup.html:208-218, 1096-1116`):
- Strip: `.lunar-strip { display:grid; grid-template-columns:repeat(20, 1fr);
  gap:3px; margin-top:20px; padding:14px; background:rgba(15,23,42,0.4);
  border-radius:14px; border:1px solid rgba(255,255,255,0.06); }`
  (`role="list"`, collapses to `repeat(10, 1fr)` on narrow —
  `panels_overview_mockup.html:243, 356`).
- Cell: `.lunar-cell { aspect-ratio:1; border-radius:4px; font-size:9px;
  font-weight:700; cursor:pointer; transition:all 0.2s ease; }` with
  `role="listitem"` + a `title="Jul 20 · Full Moon · 100%"`-style tooltip per day.
- **Hover (currently MISSING):** `.lunar-cell:hover { transform:scale(1.18);
  z-index:1; }`
- Phase-tint classes (one per moon phase, drives the calendar visual):
  `.lunar-cell.new`, `.wax-cres`, `.first-q`, `.wax-gib`,
  `.full` (light gradient `linear-gradient(135deg, #f8fafc, #cbd5e1)`),
  `.wan-gib`, `.last-q`, `.wan-cres` — `dashboard_mockup.html:1122-1129`.
- Condensed 10-cell mini variant: `.lunar-mini { display:grid;
  grid-template-columns:repeat(10, 1fr); gap:3px; margin-top:4px; }`
  (`dashboard_mockup.html:722-723`; used in the condensed sheet at
  `dashboard_mockup.html:3511-3513`).
- The current .mjs renders **plain flex rows** instead of this calendar. Migration
  should add the strip (or at least the condensed `.lunar-mini`) so the panel
  matches the mockup's phase-calendar identity.

### 4.4 Dark-sky callout (`.lunar-callout` / `.lunar-good-day`) — MISSING in the panel
Mockup `dashboard_mockup.html:1130-1132`, markup
`dashboard_mockup.html:3563-3566` (`panels_overview_mockup.html:219-221, 1118-1121`):
- `.lunar-callout { display:flex; gap:16px; margin-top:14px; align-items:center;
  flex-wrap:wrap; }`
- `.lunar-callout-label { font-size:11px; color:#94a3b8; text-transform:uppercase;
  letter-spacing:1px; font-weight:700; }` ("Best dark-sky days:").
- `.lunar-good-day { background:rgba(16,185,129,0.15);
  border:1px solid rgba(16,185,129,0.4); color:#10b981; padding:5px 12px;
  border-radius:100px; font-size:11px; font-weight:700; }`
  (e.g. `🌑 Aug 1–4 · New Moon week`). Keep the visual but prefer the shared
  `--success` token over the literal green.

### 4.5 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:637-675`; live sheet markup
`dashboard_mockup.html:3487-3567` (`#sheet-lunar`, `role="dialog"`
`aria-label="Lunar Forecast"`, head `🌙 Lunar Forecast · 60-day`). The inspector
drawer uses a `.rail-sheet` wrapper (the "Generic rail slide-in sheet, shared by
Gear/Crew/Celestial/Lunar/History") with:
- Head: `.rail-sheet-head` + `.h` (`🌙 Lunar Forecast` + `.sub` "60-day").
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label="Close Lunar Forecast"` — `dashboard_mockup.html:3494`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label; `.fs-ico`
  rotates 180° on `.rail-sheet.fullscreen`, and the label swaps
  `.fs-enter-label` → `.fs-exit-label`).
- **Condensed vs fullscreen switching** (`dashboard_mockup.html:672-675`):
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper, the `.rail-sheet-head`, the close button,
  or the fullscreen toggle**, so the full-only block is never shown and there is no
  expand control. Migration should wrap the body in `.rail-sheet` and add the
  `.rail-sheet-full` toggle so the condensed→fullscreen UX from the mockup works.

### 4.6 CTA button
The .mjs "Open Full Forecast" button (lines 77–80) inlines an accent-tinted button
(`border:1px solid rgba(6,182,212,.3); background:rgba(6,182,212,.08);
color:#06b6d4`). Keep the visual but move to `--accent` / `--border` tokens, and
add the missing hover/focus states.

### 4.7 Accessibility (from AGENTS.md §3/§6)
- The full-view CTA is already a `<button type="button">` (line 77) — keep it and
  give it a descriptive `aria-label` ("Open full lunar forecast").
- Add `aria-label` to the close and fullscreen-toggle buttons (as the mockup does,
  `dashboard_mockup.html:3494`).
- The phase strip must be `role="list"` with per-day `role="listitem"` + `title`
  (mockup `dashboard_mockup.html:3541`); the illustrative icons stay
  `aria-hidden="true"` (`dashboard_mockup.html:3501`).
- Drawer open/close already driven by `inspector-open` on `globalRightInspector` —
  ensure focus moves into the drawer on open and returns to the rail trigger on
  close.
- Target sizing: 44×44px minimum hit area; ensure close/fullscreen buttons meet it.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of recomputing the moon phase inline at mount time.

### 5.1 Replace the data read
- Delete the inline synodic-month math in `_lunarForecastPanelBuildBodyHtml()`
  (lines 29–58) that anchors to `2024-01-11T11:57:00Z` and re-derives phase /
  illumination / next-full-moon.
- Introduce a small `_readLunar()` helper that returns
  `window.appDataStore.getLunar()`. Keep the same defensive shape: an object the
  builder maps into the `rows` array (phase name, illumination %, next full moon),
  and — for the mockup parity above — the calendar/dark-sky fields
  (`{ phaseName, illumination, nextFullMoon, moonrise, moonset, calendar:[…],
  darkSkyWindows:[…] }`). Empty/undefined on miss → the existing "Lunar data
  unavailable." placeholder path (unchanged).
- The store must populate lunar data during `preloadAppData()` by calling the
  canonical `LunarPhasePresenter.getLunarForecastData(locationInfo, mode)`
  (`src/presenters/LunarPhasePresenter.mjs:78`) once — anchored to the active
  location so moonrise/moonset and dark-sky windows are real, not omitted. The
  panel no longer owns the phase math.

### 5.2 Keep everything else identical
- Markup builder `_lunarForecastPanelBuildBodyHtml` (28) — the **row-rendering and
  block structure stay**; only the data source of `rows` changes. The
  `.sheet-condensed` / `.sheet-full-only` split, the 3-row cap in condensed
  (line 67), and the placeholder text are **unchanged** (aside from the §4 chrome
  additions, which are additive).
- CTA event wiring (`#lunar-panel-open-full` →
  `window.globalOpenLunarForecastInline()`, lines 117–130) — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's lunar data changes (active location changes, or the daily
  UTC-day rollover invalidates the forecast), the store's `subscribe()` should call
  the panel's `refresh()` if it is the currently mounted inspector panel. No
  per-mount recomputation.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT fabricate lunar values — the store carries real phase / illumination /
  moonrise-moonset / dark-sky data from `LunarPhasePresenter`. If a field is
  missing, fall through to the "Lunar data unavailable." placeholder rather than
  synthesizing it inline.
- Do NOT re-derive the phase inside the panel again "as a fallback" — that is the
  exact coupling this migration removes.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.

## 6. Acceptance for the migration

- [ ] `_lunarForecastPanelBuildBodyHtml()` sources its rows from
      `window.appDataStore.getLunar()`; no inline synodic-month math remains in the
      panel.
- [ ] `preloadAppData()` in `appDataStore` computes lunar data once (via
      `LunarPhasePresenter.getLunarForecastData()`), location-aware.
- [ ] Mockup UI/UX preserved: design tokens used (not raw hex/rgba),
      `.lunar-current` card with `.lunar-current-meta.hint`, `.lunar-strip` /
      `.lunar-cell` calendar (with `:hover` scale) or condensed `.lunar-mini`,
      `.lunar-callout` dark-sky chips, drawer wrapped in `.rail-sheet` with working
      close + fullscreen toggle and `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup byte-for-byte equivalent for the same input data.
- [ ] "Open Full Forecast" CTA still calls `globalOpenLunarForecastInline()`;
      close + fullscreen toggle still work.
- [ ] `src/shell/shell.tests.js` (LunarForecastPanel) still passes; add a
      store-backed test asserting the panel renders from
      `appDataStore.getLunar()`.

## 7. Cross-references
- Presenter / source of truth: `src/presenters/LunarPhasePresenter.mjs`
  (`getLunarForecastData`, line 78).
- Related services: `src/services/AstroEvaluator.mjs` (astronomical calc /
  sky-timeline prep), `src/services/WeatherService.mjs` (`window.__tdWeatherService`
  seam), `src/services/AstroEventsService.mjs` (celestial events),
  `src/utils/EnvironmentUtils.mjs` (moon-phase / moon-times helpers).
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (lunar chrome + `#sheet-lunar`,
  lines 1112-1132 / 3487-3567), `proposal/panels_overview_mockup.html`
  (Panel 9 — Lunar Forecast, lines 201-221 / 1072-1121),
  `proposal/active_trip_workspace_mockup.html` (Lunar overview tile / briefing,
  lines 283-295 / 2259-2261 / 2811-2814).
