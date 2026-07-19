# CrewPanel — Migration Companion (current → data-driven design)

> `src/panels/CrewPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-fetching per mount.

## 1. What the panel is

`CrewPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.
The panel renders the trip's crew / companions (people and pet companions) in two
modes:

- **Condensed** (`.sheet-condensed`): a header bar (👥 "Adventure Crew" title +
  "Trip companions" sub-label) + up to 4 member rows (emoji avatar + name + role)
  + an "Open Crew Editor" CTA. When the crew list is empty it shows a centered
  "No crew members added yet" empty state.
- **Full-only** (`.sheet-full-only`): expanded roster of up to 16 members (emoji
  avatar + name + role pushed right), or an explanatory empty-state paragraph.
  This block is hidden in condensed/drawer mode.

Clicking the "Open Crew Editor" CTA calls `window.globalOpenCrewQuickEditor()`
(the real full-view opener, loaded via `CrewQuickEditor.html`). An optional
`designingContext: true` prop prepends a purple "← Back to Trip Designer" bar
(T.15) that closes the inspector and flips `globalShellMode` back to `'designing'`.

## 2. Current data source (the part that changes)

The **only** data entry point is inline inside `_crewPanelBuildBodyHtml()`
(lines 41–49 of `CrewPanel.mjs`). It reads directly from `localStorage`:

1. **Primary:** `window.localStorage.getItem('crew_explorers_list')` — a raw JSON
   array of crew member objects (mirror written by the legacy `FloatingCrew`
   widget + `CrewQuickEditor`).
2. There is **no repository abstraction** and **no defensive fallback source** —
   the read is wrapped in a single `try/catch` (line 43–49) that falls through to
   an empty array on any parse/access failure.

The returned array items are shaped as:

```
{ name | displayName, role | type, emoji }
```

Helpers used inline (no separate functions):
- Name resolution: `m.name || m.displayName || 'Member'` (57, 86).
- Role resolution: `m.role || m.type || ''` (60, 87).
- Avatar emoji: `m.emoji || '👤'` (61, 88) — a single emoji glyph, NOT a gradient
  avatar (the mockup uses initials-in-gradient-circle avatars — see §4).
- All text is HTML-escaped via `_escC()` (`_escC(name)`, `_escC(role)`) — keep this.

Note: the panel's localStorage key `crew_explorers_list` is the **legacy key**; the
data-driven store should own the canonical crew collection (see §5.1).

## 3. Mount contract (keep as-is)

Exposed on `window.CrewPanel` (line 147):

```
{
  mount(slotEl, props),     // sets slotEl.innerHTML = _crewPanelBuildBodyHtml(props), wires events
  unmount(),                // no-op (layout lives on inner wrapper, torn down with innerHTML)
  refresh(slotEl, props),   // === mount
  getContent(props)         // returns the HTML string (for globalShowPanel('crew'))
}
```

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the body returned
by `_crewPanelBuildBodyHtml` (lines 51, 78) so the inspector flex-column layout
still works and `InspectorSlot.unmountCurrent()` resets innerHTML cleanly with no
style leak to sibling panels. Event wiring (lines 111–142) is:
- `#crew-panel-back-to-td` (T.15) → `globalRightInspector.close()` +
  `globalShellMode.set('designing')`.
- `#crew-panel-open-full` → `window.globalOpenCrewQuickEditor()`.

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`CrewPanel.mjs` hardcodes raw inline styles (e.g. `rgba(255,255,255,.06)`, explicit
`padding:10px 20px`, literal colors `#f8fafc` / `#94a3b8`) and has **no hover/focus
states, no `.rail-sheet` chrome, and no design tokens**. The migration must bring
the panel in line with the mockup's design system, not just rewire the data. The
current member rows are plain emoji+text rows, whereas the mockups use gradient
**initials avatars**, role/stat cards, and a condensed mini-list with weight bars.

### 4.1 Design tokens (use these, not raw rgba)
From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--border-strong)`, `var(--text-primary)`,
  `var(--text-secondary)`, `var(--text-tertiary)`, `var(--accent)`,
  `var(--accent-blue)`, `var(--accent-purple)`, `var(--bg-mid)`,
  `var(--bg-*)`, `var(--success)`.
- The panel must reference these tokens instead of copying literal colors, so it
  follows the app theme (and any future light/dark adaptation) automatically.

### 4.2 Drawer chrome (`.rail-sheet`) — currently absent in the panel
Mockup `dashboard_mockup.html:637-675` + `3311-3405`: the inspector drawer uses a
`.rail-sheet` wrapper (shared by Gear / Crew / Celestial / Lunar / History) with:
- Head: `.rail-sheet-head` (`padding:16px 20px; border-bottom:1px solid var(--border)`)
  with `.h` title (`font-size:16px; font-weight:800`) + `.sub` (`font-size:11px;
  color:var(--text-secondary)`) + `.actions` (close + fullscreen).
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label="Close Crew"`) — `dashboard_mockup.html:656-657`.
- Fullscreen toggle: `.rail-sheet-full` (`padding:0 12px; font-size:10px;
  font-weight:800; text-transform:uppercase; letter-spacing:0.5px`, icon rotates on
  `.rail-sheet.fullscreen`) — `dashboard_mockup.html:658,667`.
- **Condensed vs fullscreen switching** (`dashboard_mockup.html:672-675`):
  - `.sheet-full-only { display:none; }` by default.
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the fullscreen/close toggle buttons**,
  so the full-only block is never shown and there is no expand control. Migration
  should wrap the body in `.rail-sheet` (or emit the head + body structure the
  shell's `InspectorSlot` expects) and add the close + `.rail-sheet-full` toggle so
  the condensed→fullscreen UX from the mockup actually works. Note: the shell's
  inspector chrome may already supply `.rail-sheet` head chrome — verify against
  `InspectorSlot` before duplicating; the panel must at minimum emit markup that
  the chrome can target (`.sheet-condensed` / `.sheet-full-only`).

### 4.3 Condensed member rows — gap vs mockup `.mini-row`
Mockup `dashboard_mockup.html:698-705` (`.mini-list` / `.mini-row`):
- Row: `display:flex; align-items:center; gap:10px; padding:9px 11px;
  border-radius:10px; background:rgba(15,23,42,0.4); border:1px solid var(--border);`
- Avatar `.ava`: `width:30px; height:30px; border-radius:50%; flex-shrink:0;
  display:flex; align-items:center; justify-content:center; font-size:11px;
  font-weight:800; color:#fff; background:linear-gradient(135deg,#a78bfa,#06b6d4);`
  (initials, NOT an emoji).
- Title `.mr-title`: `font-size:12px; font-weight:700; color:var(--text-primary);`
- Sub `.mr-sub`: `font-size:10px; color:var(--text-tertiary);`
- Val `.mr-val` (optional, e.g. trip count): mono font, `var(--accent)`.
- The current `.mjs` rows (lines 62–66) use an emoji `<span>` + bare name/role
  text with raw `rgba` borders and **no card surface, no radius, no hover**. Migration
  should adopt the `.mini-row` / `.ava` / `.mr-*` structure and convert `m.emoji`
  to initials, or keep the emoji only if the store carries no initials (prefer the
  mockup's initials-in-gradient avatar).

### 4.4 Full-only crew cards — gap vs mockup `.crew-card`
Mockup `dashboard_mockup.html:1085-1094` + `panels_overview_mockup.html:160-169`:
- Grid `.crew-grid`: `display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:14px;`
- Card `.crew-card`: `padding:18px; border-radius:14px; background:rgba(15,23,42,0.4);
  border:1px solid var(--border); transition:all 0.25s ease;`
- **Hover (currently MISSING in .mjs):** `.crew-card:hover {
  transform:translateY(-2px); border-color:rgba(139,92,246,0.3); }`
- Avatar `.crew-avatar`: `width:48px; height:48px; border-radius:50%;
  background:linear-gradient(135deg,#a78bfa,#06b6d4); display:flex; align-items:center;
  justify-content:center; font-size:17px; font-weight:800; color:#fff; margin-bottom:10px;`
- Name `.crew-name`: `font-weight:700; font-size:15px; color:#f8fafc;`
- Role `.crew-role`: `font-size:10px; color:#94a3b8; text-transform:uppercase;
  letter-spacing:0.8px; margin-bottom:12px;`
- Stat `.crew-stat`: `display:flex; justify-content:space-between; font-size:11px;
  color:#cbd5e1; padding:5px 0; border-top:1px solid rgba(255,255,255,0.04);`
  with first-child label `color:#64748b`.
- The full roster shows real stats (home base, pack weight, last trip, trips
  together) — `dashboard_mockup.html:3364-3399`. The current `.mjs` full-only view
  (lines 78–102) shows only name + role with **no card surface, no avatar circle,
  no stats, no hover**. The migration should align the full-only block to the
  `.crew-card` spec; stats require the store to carry them (see §5.1) — if absent,
  render the name/role-only card but keep the `.crew-card` chrome + hover.

### 4.5 Composition summary (condensed) — mockup reference, optional
Mockup `dashboard_mockup.html:3324-3345` shows a condensed `.mini-stats` strip
(members / total kg / avg kg) + a `.bar-row` pack-weight spread + a `.mini-list`
roster with weight/trip counts. This is richer than the current `.mjs` condensed
view. The migration of `CrewPanel.mjs` should at minimum preserve the existing
member-row list; adopting the `.mini-stats`/`.bar-row` summary is a UI/UX
enhancement that MUST use the same tokens/classes and MUST remain driven by
store data (no hardcoded counts).

### 4.6 Accessibility (from AGENTS.md §3/§6)
- Member rows / cards should be focusable interactive elements with
  `aria-label` = name + role (the mockup uses `role="listitem"` cards and
  `role="button"` avatar toggles in the Trip Designer picker — `trip_designer_mockup.html:918-930`).
- Close / fullscreen-toggle buttons need `aria-label` (mockup: `aria-label="Close Crew"`,
  `aria-label="Toggle full screen"`).
- Drawer open/close already driven by `inspector-open` class on `globalRightInspector`
  — ensure focus moves into the drawer on open and returns to the rail trigger on close.
- Target sizing: 44×44px minimum hit area for the close/fullscreen CTA and the
  "Open Crew Editor" button (the current CTA is `padding:10px` full-width — verify
  height ≥ 44px; the mockup `.rail-sheet-close`/`.rail-sheet-full` are 30px and rely
  on the shell chrome padding — confirm against `InspectorSlot`).
- Reduced motion: any `transform`/hover transitions should respect
  `@media (prefers-reduced-motion: reduce)`.

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `localStorage['crew_explorers_list']` at mount time.

### 5.1 Replace the data read
- Delete the `localStorage.getItem('crew_explorers_list')` + `JSON.parse` logic in
  `_crewPanelBuildBodyHtml()` (lines 42–49).
- New read returns `window.appDataStore.getCrew()` (proposed store accessor — note
  the name; if the store exposes a different crew accessor, keep it on
  `window.appDataStore`). Keep the same defensive shape (array of the object above;
  empty array on miss).
- The store must populate crew during `preloadAppData()` from the canonical crew
  source (the repository / service that currently backs `crew_explorers_list`, e.g.
  a `CrewRepository` or the existing crew service behind `CrewQuickEditor`) **once**.
  The panel no longer owns that fetch.
- If the store carries richer fields (initials, home base, pack weight, trips
  together, avatar gradient), the builder may adopt the `.crew-card` / `.mini-row`
  specs from §4; if it carries only name/role/emoji, keep the existing row shape but
  still use tokens + add the missing hover/focus chrome.

### 5.2 Keep everything else identical
- Markup builder `_crewPanelBuildBodyHtml` (35) — **structure preserved**; only the
  data source swaps. It already renders purely from the `members` array.
- Event wiring (close, back-to-designer, "Open Crew Editor" → `globalOpenCrewQuickEditor`)
  — **unchanged**.
- `designingContext` bar, `.sheet-condensed` / `.sheet-full-only` split — **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.

### 5.3 Refresh wiring
- When the store's crew collection changes (user adds/removes/edits a member via
  `CrewQuickEditor`), the store's `subscribe()` should call the panel's `refresh()`
  if it is the currently mounted inspector panel. No per-mount re-fetch from
  `localStorage`.

### 5.4 What NOT to do
- Do NOT move the inline styles into an external sheet (panel is intentionally
  self-contained; matches the other inspector panels).
- Do NOT synthesize avatars/stats the store does not carry (the "don't fake" rule:
  the store carries real `name`/`role`/`emoji`/stats from the canonical source).
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is inlined,
  not bundled). Access the store via `window.appDataStore`.
- Do NOT keep the legacy `crew_explorers_list` `localStorage` read as a fallback —
  the store is the single source of truth post-migration.

## 6. Acceptance for the migration

- [ ] Data read lives in `window.appDataStore` (proposed `getCrew()`); no
      `localStorage['crew_explorers_list']` read in the panel.
- [ ] `preloadAppData()` in `appDataStore` populates crew once (from the canonical
      crew source behind `CrewQuickEditor`).
- [ ] Mockup UI/UX preserved: design tokens used (not raw rgba), condensed rows use
      `.mini-row`/`.ava` structure, full-only uses `.crew-card` with hover state,
      drawer wrapped/switched via `.sheet-condensed`/`.sheet-full-only` (+ `.rail-sheet`
      chrome if the shell does not already supply it).
- [ ] Rendered markup equivalent for the same input data (name/role/emoji preserved).
- [ ] "Open Crew Editor" CTA + close + back-to-designer still work.
- [ ] `panel-content.tests.js` (CrewPanel) still passes; add a store-backed test
      asserting the panel renders from `appDataStore.getCrew()`.
- [ ] a11y: focusable rows/cards with `aria-label`, close/fullscreen buttons have
      `aria-label`, focus moves into/out of drawer on open/close.

## 7. Cross-references
- Source panel: `src/panels/CrewPanel.mjs`
- Legacy data key: `localStorage['crew_explorers_list']` (to be removed)
- Canonical crew source: the service/repository behind `CrewQuickEditor.html`
  (full-view opener: `window.globalOpenCrewQuickEditor`)
- Store: `src/stores/appDataStore.mjs`
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`, `LunarForecastPanel.mjs`,
  `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`, `StatsPanel.mjs`,
  `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (rail-sheet chrome
  `637-675`, `.crew-card`/`.crew-grid` `1085-1094`, crew sheet markup `3311-3405`),
  `proposal/panels_overview_mockup.html` (Panel 6 Adventure Crew `160-169`, `865-915`),
  `proposal/trip_designer_mockup.html` (crew member avatar picker `458-504`, `910-934`).
