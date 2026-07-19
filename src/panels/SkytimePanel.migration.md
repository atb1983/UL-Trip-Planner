# SkytimePanel — Migration Companion (current → data-driven design)

> `src/panels/SkytimePanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`SkytimePanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders a **sky-timeline** — a daylight timeline showing sunrise,
sunset, golden hour, daylight duration, and moon phase for the selected location
and date.

- **Condensed** (`.sheet-condensed`): header (🌇 "Skytime Line" + sub "Daylight
  and twilight transitions") + key-times row (Sunrise / Sunset) + daylight
  duration + optional golden-hour / moon-phase rows + "Open Full Timeline" CTA.
- **Full-only** (`.sheet-full-only`): expanded 24-hour timeline + full solar-event
  table. This block is hidden in condensed/drawer mode.

The CTA (`#skytime-panel-open-full`) calls
`window.globalRightInspector.mountPanel('celestial')` to open the Celestial
Outlook for the full sky timeline. There is **no `designingContext` bar** in this
panel (unlike FavouritesPanel).

## 2. Current data source (the part that changes)

`_readSkyData()` (lines 44–90) is the **only** data entry point:

1. **Primary:** `window.AstroEventsService.getSunTimes()` — the canonical
   astro-evaluator service (`src/services/AstroEventsService.mjs`, same source
   used by `CelestialOutlookPanel`).
2. **Fallback:** `localStorage['td_astro_events']` — mirror written by the legacy
   floating-celestial widget + V2 panel.

Both reads are defensive (`try/catch`, never throws). The returned object is
shaped as:

```
{ sunrise:string?, sunset:string?, goldenHour:string?, moonPhase:string?, daylightHrs:string? }
```

Times are human strings like `"06:20"` (parsed later via `_parseTimeToHours`,
lines 28–38). `daylightHrs` is **synthesized** by the panel itself (lines 76–87)
from `sunrise`/`sunset` — it is NOT supplied by the service. The helper
`_buildTimelineBar()` (lines 95–121) computes `risePct`/`setPct`/`dayPct` from
the parsed hours to position the gradient segments and emoji sun markers.

Note: the wind/weather layer is NOT read by this panel — only solar/moon events.
`WeatherService` on `window` is not consulted here.

## 3. Mount contract (keep as-is)

Exposed on `window.SkytimePanel` (lines 234–243):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _buildHtml(props), wires CTA click
  unmount(),                // no-op (layout lives on inner .sheet-* blocks, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('skytime'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the panel HTML
returned by `_buildHtml` (lines 128–213) so they switch correctly under the
shared `.rail-sheet.fullscreen` rules applied by the shell's drawer chrome.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`SkytimePanel.mjs` hardcodes raw inline styles (e.g. `rgba(15,23,42,.8)`,
`rgba(255,255,255,.06)`, explicit `padding:16px 20px 8px`, literal `#f8fafc` /
`#94a3b8` / `#fbbf24` colors) and has **no `.rail-sheet` chrome wrapper, no
fullscreen toggle, no hover/focus states, and no design tokens**. The migration
must bring the panel in line with the mockup's design system, not just rewire the
data.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--accent)`, `var(--accent-purple)`, `var(--success)`,
  `var(--warning)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Sky track (`.sky-track`) — currently absent in the panel
Mockup `dashboard_mockup.html:825-830, 4244-4248, 4265-4268`: the hero element is
a `.sky-track` (height `92px`, condensed / `120px` fullscreen; `border-radius:12px`;
`border:1px solid rgba(255,255,255,0.06)`) containing:
- `.sky-arc` SVG (`viewBox="0 0 100 40"`, `path d="M2,38 Q50,-8 98,38"` — the sun
  arc, dashed `stroke:rgba(255,255,255,0.5)`).
- `.horizon` (1px line at `bottom:34px`).
- `.sky-sun` (22×22 radial-gradient dot, `box-shadow:0 0 16px rgba(245,158,11,0.8)`,
  positioned via `left`/`top` percentages — `left:62%` in the mockup).
- The current `.mjs` `_buildTimelineBar()` (lines 107–120) is a **rough flat
  gradient bar**, not the `.sky-track`/`.sky-arc`/`.sky-sun` structure. Migration
  should emit the real `.sky-track` markup so the arc + sun-marker visualization
  from the mockup renders.

### 4.3 Phase bar + legend (`.sky-phase-bar` / `.sky-legend`) — currently absent
Mockup `dashboard_mockup.html:832-840, 4271-4285`: a segmented `.sky-phase-bar`
(`height:10px; border-radius:99px`) with `.night`(`#1e293b`) / `.twilight`(`#6366f1`)
/ `.golden`(`#f59e0b`) / `.day`(`#38bdf8`) spans sized by percentage. A
`.sky-legend` (`.k` + `.sw` 10×10 swatches) labels each phase. The `.mjs` emits
none of this — add it to the fullscreen view.

### 4.4 Event cards (`.sky-ev` / `.sky-events`) — partially present, wrong styling
Mockup `dashboard_mockup.html:841-844, 4253-4256, 4286-4295`:
- `.sky-events { display:grid; grid-template-columns:repeat(2,1fr); gap:8px; margin-top:14px; }`
- `.sky-ev { display:flex; align-items:center; gap:8px; padding:9px 11px;
  border-radius:10px; background:rgba(15,23,42,0.4); border:1px solid rgba(255,255,255,0.06); }`
- `.sky-ev .t { font-family:'JetBrains Mono',monospace; font-weight:800; font-size:13px;
  color:var(--text-primary); margin-left:auto; }`
- `.sky-ev .lbl { font-size:11px; color:var(--text-secondary); }`
The current `.mjs` uses plain flex rows with `border-bottom:1px solid rgba(255,255,255,.04)`
(lines 196–198) — replace with the `.sky-ev` card styling and grid. Note the
mockup's condensed `.sky-ev` rows are golden-hour AM/PM (`06:20–07:05`,
`19:00–19:46`); the fullscreen `.sky-ev` lists dawn/sunrise/golden-ends/noon/golden-starts/
sunset/dusk/moonrise. The `.mjs` currently lists Sunrise/Sunset/Golden Hour/Moon
Phase/Daylight — align the rows to the mockup event set where the store provides
the data (dawn/noon/dusk need `AstroEventsService` fields beyond the current
`sunrise`/`sunset`/`goldenHour`/`moonPhase`; see §5.1).

### 4.5 Condensed stats (`.mini-section` / `.mini-stats` / `.mini-h`) — currently absent
Mockup `dashboard_mockup.html:678-696, 4235-4250`:
- `.mini-section { margin-bottom:18px; }`
- `.mini-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }`
- `.mini-stat { background:rgba(15,23,42,0.4); border:1px solid rgba(255,255,255,0.06);
  border-radius:10px; padding:10px 8px; text-align:center; }`
- `.mini-stat .v { font-family:'Outfit'; font-weight:850; font-size:18px; color:var(--accent); line-height:1; }`
- `.mini-stat .l { font-size:8.5px; color:var(--text-tertiary); text-transform:uppercase;
  letter-spacing:0.6px; margin-top:5px; font-weight:700; }`
- `.mini-h { display:flex; justify-content:space-between; font-size:10px; font-weight:800;
  letter-spacing:0.8px; text-transform:uppercase; color:var(--text-tertiary); }`
  with `.mini-h .lnk { color:var(--accent); cursor:pointer; }` (the "Full timeline →"
  link that triggers fullscreen).
The current `.mjs` uses inline `padding:8px 20px; display:flex; gap:10px` key-times
rows (lines 136–143) and `justify-content:space-between` rows (lines 146–162) —
replace with `.mini-section` / `.mini-stats` / `.mini-h` markup for visual parity.

### 4.6 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:640-675, 4222-4231`: the inspector drawer uses a
`.rail-sheet` wrapper with:
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, icon rotates on
  `.rail-sheet.fullscreen`).
- Header `.h` carries the title + `.sub` ("Today · <location>").
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
but **without the `.rail-sheet` wrapper or the fullscreen toggle button** — and
the shell's `InspectorSlot` supplies the `.rail-sheet` chrome at the drawer level,
so the `.sheet-full-only` switch is driven by the shell's `.fullscreen` class.
Migration should ensure the inner blocks stay compatible with the shell-supplied
`.rail-sheet` (the panel does NOT re-emit `.rail-sheet` itself — the shell owns
it; see §5.4). The mockup also wires `data-sheet-fullscreen` on the `.mini-h .lnk`
("Full timeline →") so the condensed "full" link expands the drawer — preserve
that affordance.

### 4.7 Accessibility (from AGENTS.md §3/§6)
- The "Open Full Timeline" CTA (`#skytime-panel-open-full`, lines 170–173) is a
  `<button>` — keep it; add `aria-label` (e.g. "Open full Skytime Line timeline").
- Drawer open/close already driven by `inspector-open` class on
  `globalRightInspector` — ensure focus moves into the drawer on open and returns
  to the rail trigger on close.
- Target sizing: 44×44px minimum hit area — the CTA and (shell-supplied) close /
  fullscreen buttons must meet it.
- `role="dialog"` + `aria-label="Skytime Line"` live on the shell's `.rail-sheet`
  (mockup line 4222) — keep the panel's inner content labelled.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `AstroEventsService` / `localStorage` at mount time.

### 5.1 Replace the data read
- Delete the `AstroEventsService` + `localStorage` fallback logic in
  `_readSkyData()` (lines 44–74).
- New `_readSkyData()` returns `window.appDataStore.getSkytime()` (the store's
  skytime snapshot). Keep the same defensive shape (object with the 5 fields above;
  all-null on miss).
- The store must populate skytime during `preloadAppData()` by calling
  `AstroEventsService.getSunTimes()` once (and applying the `localStorage` mirror
  fallback) and computing `daylightHrs`. The panel no longer owns that fetch or the
  daylight computation — OR, if daylight stays panel-side, the store still supplies
  `sunrise`/`sunset` and the panel computes `daylightHrs` from them (keep the
  existing `_parseTimeToHours` + lines 76–87 logic).
- **Phase-bar / extended events gap:** the mockup fullscreen view shows dawn,
  solar noon, dusk, and moonrise (lines 4287–4294) which exceed the current
  `AstroEventsService` fields (`sunrise`/`sunset`/`goldenHour`/`moonPhase`). If
  `appDataStore.getSkytime()` only carries the 5 current fields, render only the
  events that exist and omit dawn/noon/dusk/moonrise rows rather than faking them.
  Flag to the store owner that the mockup wants a richer `getSkytime()` shape.

### 5.2 Keep everything else identical
- Markup builder `_buildHtml` (123) — **unchanged contract** (renders purely from
  the `sky` object; swapping the source is invisible). The UI/UX polish in §4
  (`.sky-track`, `.sky-phase-bar`, `.sky-ev`, `.mini-section`) is a *visual* upgrade
  layered on the same builder — acceptable as long as the data shape stays
  compatible.
- Event wiring (CTA → `globalRightInspector.mountPanel('celestial')`, lines 221–231)
  — **unchanged**.
- `.sheet-condensed` / `.sheet-full-only` split — **unchanged** (the shell's
  `.rail-sheet.fullscreen` switch drives visibility).
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's skytime changes (location/day change), the store's
  `subscribe()` should call the panel's `refresh()` if it is the currently mounted
  inspector panel. No per-mount re-fetch.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels). When adopting `.sky-*`,
  `.mini-*`, `.rail-sheet-*` classes, reference the shared mockup stylesheet
  tokens — but keep the panel's own markup inline-built (no `<link>`/external CSS
  in the panel file).
- Do NOT synthesize dawn/noon/dusk/moonrise if the store lacks those fields (the
  "don't fake sky data" rule — only render events the store actually carries).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT re-emit `.rail-sheet` / `.rail-sheet-head` / `.rail-sheet-close` inside
  the panel — the shell's `InspectorSlot` owns the drawer chrome. The panel only
  emits `.sheet-condensed` / `.sheet-full-only` inner content (as today).

## 6. Acceptance for the migration

- [ ] `_readSkyData()` reads from `window.appDataStore.getSkytime()`, no
      `AstroEventsService` / `localStorage` fallback in the panel.
- [ ] `preloadAppData()` in `appDataStore` fetches skytime once (via
      `AstroEventsService.getSunTimes()` + `td_astro_events` mirror fallback).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), `.sky-track` +
      `.sky-sun` arc visualization present, `.sky-phase-bar` + `.sky-legend` in
      fullscreen, `.sky-ev` event cards with correct grid/padding, `.mini-section`
      / `.mini-stats` condensed stats, "Full timeline →" link expands the drawer.
- [ ] No dawn/noon/dusk/moonrise rows faked when the store lacks those fields.
- [ ] Rendered markup logically equivalent for the same input data (same events,
      same daylight value).
- [ ] "Open Full Timeline" CTA + condensed fullscreen link still work.
- [ ] `panel-content.tests.js` (SkytimePanel) still passes; add a store-backed
      test asserting the panel renders from `appDataStore.getSkytime()`.

## 7. Cross-references
- Service: `src/services/AstroEventsService.mjs` (`getSunTimes()` — canonical
  solar/moon source, shared with `CelestialOutlookPanel`).
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `GearClosetPanel.mjs`,
  `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`, `FavouritesPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (Skytime Line drawer:
  `4244-4296`; tokens `824-844`, `678-696`, `640-675`),
  `proposal/dashboard_panels/skytime.html` (extracted panel fragment),
  `proposal/active_trip_workspace_mockup.html` (celestial/sky overview tile
  `2253-2275`, inspector panel `2975`).
