# PreferencesPanel — Migration Companion (current → data-driven design)

> `src/panels/PreferencesPanel.mjs` as it exists today and how an AI agent should
> migrate it to the shared preload-store model so it reads real, warmed data
> instead of re-reading preferences at mount time.

## 1. What the panel is

`PreferencesPanel` is an **inspector-slot adapter** — it renders into the
**right-side inspector drawer** (`#shell-inspector`, a fixed 420px column in the
shell grid that slides in/out via the `inspector-open` CSS class on
`globalRightInspector` / `InspectorSlot`). It is NOT an always-visible column; the
drawer is hidden until a panel mounts and closes via the ✕ / card-select.

The panel is the P5.1 proof-of-concept for the panel-as-inspector-slot pattern
(`PreferencesPanel.mjs:13-15`). It is a **thin wrapper**: it does not own any
markup. It calls the global rendering functions from
`src/components/Preferences.html` (inlined by the GAS pipeline) —
`window.getMarkup()` to build the body and `window.wirePreferenceHandlers()` to
bind toggle/save/CTA logic (`PreferencesPanel.mjs:35-95`). It also initializes the
Phase 141 Pro upsell delegated listener (`PreferencesPanel.mjs:91-94`).

The panel renders user preference settings/toggles: API keys, plugin tiers,
locale, theme/units, notifications, activities, and inspiration sources — i.e.
everything covered by `src/stores/userPreferencesStore.js`.

Condensed vs fullscreen: it emits a `.sheet-condensed` block (the full
`window.getMarkup()` output) plus a `.sheet-full-only` block (an expanded-view
header), exactly like the Favourites drawer split
(`PreferencesPanel.mjs:44-71`).

## 2. Current data source (the part that changes)

The panel itself owns **no data read**. All preference data is read *inside*
`window.getMarkup()` + `window.wirePreferenceHandlers()`, which live in
`src/components/Preferences.html` and ultimately read from
`src/stores/userPreferencesStore.js`.

The underlying `userPreferencesStore` (`src/stores/userPreferencesStore.js`) reads
preferences from these sources at the time it is asked:

1. **`localStorage` keys** — the canonical persistence layer for the store
   (`userPreferencesStore.js:40-64`):
   - `pref_unit` → `'g' | 'oz'` (`getUnit`/`setUnit`, `userPreferencesStore.js:69-84`)
   - `td_locale` → `'en' | 'es'` (`getLocale`/`setLocale`, `userPreferencesStore.js:89-97`)
   - `activity_<label>` → `'true' | 'false'` per activity (`getEnabledActivities`/`setActivity`, `userPreferencesStore.js:106-122`)
   - `pref_notifications` → JSON `{ notificationsEnabled, celestialNearby, weatherAdvisory, savedDayWindow }` (`getNotificationPrefs`/`setNotificationPref`, `userPreferencesStore.js:132-147`)
   - `plugin_<id>` → `'true' | 'false'` (`getPluginState`/`setPluginState`, `userPreferencesStore.js:152-159`)
   - `insp_<key>` → `'true' | 'false'` (`getInspirationSource`/`setInspirationSource`, `userPreferencesStore.js:164-171`)
2. **Injected `getUserTier()`** → `'basic' | 'pro'` (`isUserPro`, `userPreferencesStore.js:176-178`).
3. **Injected `agmStorage`** (`Storage.agm` proxy) for weight-unit reads/writes (`getUnit`/`setUnit`, `userPreferencesStore.js:70-83`).

Settings shape surfaced by the store (frozen API, `userPreferencesStore.js:229-256`):
```
{
  unit, locale,
  enabledActivities[], isActivityPluginEnabled,
  notificationPrefs { notificationsEnabled, celestialNearby, weatherAdvisory, savedDayWindow },
  pluginState[id], inspirationSource[key], isUserPro,
  validateApiKey(info, raw), validationMessage(info, raw), isHistoryEnabled
}
```

Because the panel delegates the actual reads to `window.getMarkup()` /
`window.wirePreferenceHandlers()`, today the *entire* preference graph is read
**lazily at mount time** (and re-read on every `refresh()` /
`globalShowPanel('preferences')`). There is no shared warm cache — each open of
the drawer re-reads `localStorage` and re-invokes the store.

## 3. Mount contract (keep as-is)

Exposed on `window.PreferencesPanel` (`PreferencesPanel.mjs:126-140`):

```
{
  mount(slotEl, props),     // slotEl.innerHTML = _preferencesPanelBuildBodyHtml(props), then wires handlers
  unmount(),                // no-op (innerHTML cleared by InspectorSlot.unmountCurrent())
  refresh(slotEl, props),   // === mount, preserving active .pref-chip[aria-selected] section
  getContent(props)         // returns the HTML string (for globalShowPanel('preferences'))
}
```

`props.section` selects the initial preferences tab/chip
(`preferencesPanelMount:86`, `preferencesPanelRefresh:116-122`).

All inline styles are intentional (no external stylesheet for this panel). The
`.sheet-condensed` / `.sheet-full-only` wrappers live **inside** the body HTML
returned by `_preferencesPanelBuildBodyHtml` (`PreferencesPanel.mjs:44-71`) so the
drawer flex layout works and `InspectorSlot.unmountCurrent()` resets innerHTML
cleanly with no style leak to sibling panels.

The file also monkeypatches `window.globalOpenPreferencesModal` so that, when the
inspector is available, opening Preferences mounts it in the right drawer instead
of the legacy modal (`PreferencesPanel.mjs:142-151`).

## 4. UI/UX specification (from the mockups — MUST be preserved)

The mockups define the intended look & feel. **Gap alert:** the current
`PreferencesPanel.mjs` and its delegated `window.getMarkup()` output hardcode raw
inline styles (e.g. `color:#f8fafc`, `color:#94a3b8`, explicit `padding:16px 20px`)
and have **no `.rail-sheet` chrome, no design tokens, and limited
hover/focus/active states** for the drawer itself. The migration must bring the
panel in line with the mockup's design system, not just rewire the data.

### 4.1 Design tokens (use these, not raw rgba/hex)

From `proposal/dashboard_mockup.html` `:root` / token set:
- Surfaces: `var(--border)`, `var(--text-primary)`, `var(--text-secondary)`,
  `var(--text-tertiary)`, `var(--success)`, `var(--accent)`, `var(--bg-*)`.
- The panel must reference these tokens instead of copying literal colors
  (`#f8fafc`, `#94a3b8`, `rgba(255,255,255,.06)`), so it follows the app theme
  (and any future light/dark adaptation) automatically.

### 4.2 Quick-toggle cards (`.pref-quick-card`)

Mockup `dashboard_mockup.html:467-474`:
- Grid: `.pref-quick-grid { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }`
  (`dashboard_mockup.html:468`).
- Card: `display:flex; gap:10px; align-items:flex-start; padding:12px 14px;
  background:rgba(255,255,255,0.03); border:1px solid var(--border);
  border-radius:12px;` (`dashboard_mockup.html:469`).
- Icon: `.pref-quick-icon { width:32px; height:32px; border-radius:8px;
  background:rgba(255,255,255,0.05); font-size:16px; flex-shrink:0; }`
  (`dashboard_mockup.html:470`).
- Name: `.pref-quick-name { font-weight:800; font-size:12px; color:var(--text-primary); }`
  (`dashboard_mockup.html:472`).
- Desc: `.pref-quick-desc { font-size:10.5px; color:var(--text-secondary); margin-top:2px; line-height:1.4; }`
  (`dashboard_mockup.html:473`).
- Toggle sits in the card; `.pref-quick-card .toggle { margin-top:4px; }`
  (`dashboard_mockup.html:474`).

**Hover/active state — currently MISSING in the panel body:** the mockup's
`.fav-quick-card:hover` analogue for preferences is not defined in the panel
markup; the migration should add a hover rule
(`border-color:rgba(255,255,255,0.15); background:rgba(255,255,255,0.05);`)
to match the dashboard card hover language (`dashboard_mockup.html:92-93` for the
Favourites analogue) so preference cards feel consistent.

### 4.3 Toggle switch (`.toggle`)

Mockup `panels_overview_mockup.html:85-88`:
- Base: `width:32px; height:18px; border-radius:99px;
  background:rgba(255,255,255,0.10); position:relative; flex-shrink:0; cursor:pointer;`
- On: `.toggle.on { background:var(--success); }`
- Thumb: `.toggle::after { content:''; position:absolute; top:2px; left:2px;
  width:14px; height:14px; border-radius:50%; background:#fff; transition:all 0.15s; }`
- On thumb: `.toggle.on::after { left:16px; }`

The drawer rows already emit `<div class="toggle on" role="switch"
aria-checked="true" tabindex="0" aria-label="...">` (`dashboard_mockup.html:2725`,
`panels_overview_mockup.html:500-545`). Keep this exact a11y contract.

### 4.4 Drawer chrome (`.rail-sheet`) — currently absent in the panel

Mockup `dashboard_mockup.html:638-675` + the preferences sheet markup
`dashboard_mockup.html:2705-2800`:
- Wrapper: `.rail-sheet` (`position:fixed; inset:0; z-index:9000;
  display:flex; justify-content:flex-end; pointer-events:none;
  visibility:hidden;`) + `.rail-sheet.open { pointer-events:auto; visibility:visible; }`
  (`dashboard_mockup.html:640-641`).
- Head: `.rail-sheet-head { display:flex; align-items:center; justify-content:space-between;
  padding:16px 20px; border-bottom:1px solid var(--border); }` with `.h` title
  (`⚙️ Preferences` + `.sub` "8 of 12 enabled") and `.actions`
  (`dashboard_mockup.html:652-655`).
- Close button: `.rail-sheet-close` (30px, `border-radius:8px`, secondary text,
  `aria-label="Close Preferences"`) (`dashboard_mockup.html:656-657`).
- Fullscreen toggle: `.rail-sheet-full` (uppercase 10px 800 label, `.fs-ico`
  rotates on `.rail-sheet.fullscreen`) (`dashboard_mockup.html:658-669`).
- **Condensed vs fullscreen switching:**
  - `.sheet-full-only { display:none; }` by default (`dashboard_mockup.html:673`).
  - `.rail-sheet.fullscreen .sheet-condensed { display:none; }`
    (`dashboard_mockup.html:674`).
  - `.rail-sheet.fullscreen .sheet-full-only { display:block; }`
    (`dashboard_mockup.html:675`).
- The current `.mjs` already emits `.sheet-condensed` / `.sheet-full-only` blocks
  but **without the `.rail-sheet` wrapper or the fullscreen toggle button**, so
  the full-only block is never shown and there is no expand control. Migration
  should wrap the body in `.rail-sheet` (mirroring
  `dashboard_mockup.html:2706-2800`) and add the `.rail-sheet-full` toggle + the
  `.rail-sheet-close` ✕ so the condensed→fullscreen UX actually works.

### 4.5 Full settings content (`.sheet-full-only`)

Mockup `dashboard_mockup.html:2746-2797` (and `panels_overview_mockup.html:490-548`):
- Page header `.ph` with `.ph-title` (`⚙️ Preferences · Plugin integrations`) +
  `.chip.on` "8 of 12 enabled" (`dashboard_mockup.html:2747-2750`).
- Same `.pref-quick-grid` of toggle cards, expanded descriptions, PRO chips
  (`<span class="chip pro">PRO</span>`) for pro-only rows
  (`dashboard_mockup.html:2769`).
- Data/account sections: `.up-grid` of `.up-section` cards
  (`background:rgba(15,23,42,0.4); border:1px solid rgba(255,255,255,0.06);
  border-radius:14px; padding:16px;` — `dashboard_mockup.html:883`) with
  `.up-section-h` (title + action link), `.up-field` rows
  (`display:flex; justify-content:space-between; padding:8px 0;
  border-top:1px solid rgba(255,255,255,0.04); font-size:12px;`
  `dashboard_mockup.html:887-890`) for API Keys (OpenWeather/Mapbox/Windy),
  Units, Theme, Auto-save drafts.
- The condensed mini-section uses `.mini-section` / `.mini-h`
  (`dashboard_mockup.html:678-680`) with a `.lnk` "All settings →" that triggers
  fullscreen (via `data-sheet-fullscreen`).

### 4.6 Accessibility (from AGENTS.md §3/§6)

- Toggle switches MUST be `role="switch"` + `aria-checked` + `tabindex="0"` +
  descriptive `aria-label` (already correct in the mockup rows — preserve exactly,
  e.g. `aria-label="Weather Forecast"`/`"Toggle Weather Forecast plugin"`
  `dashboard_mockup.html:2725`, `panels_overview_mockup.html:500`).
- Close / fullscreen-toggle buttons need `aria-label` (✕ "Close Preferences",
  "Toggle full screen") — `dashboard_mockup.html:2712-2713`.
- The drawer open/close is driven by the `inspector-open` class on
  `globalRightInspector` — ensure focus moves into the drawer on open and returns
  to the rail trigger on close.
- Target sizing: 44×44px minimum hit area. The 32×18 `.toggle` and 30px
  `.rail-sheet-close`/`.rail-sheet-full` are below 44px in the mockup; ensure the
  touch target is expanded (e.g. an `::before` inset or min-height) to meet
  WCAG 2.5.5 / AGENTS.md §6 Row 7 (Analogous to the dashboard status-badge
  `-2px` expander in Phase 103 PR-N).
- Focus-visible: switches/close/fullscreen must keep a clean `:focus-visible`
  outline (never `outline:none`).

## 5. Migration to the data-driven design

Goal: consume the warmed `appDataStore`
instead of reading `userPreferencesStore` / `localStorage` lazily at mount time.

### 5.1 Replace the data read

- The panel delegates reads to `window.getMarkup()` / `window.wirePreferenceHandlers()`
  (defined in `src/components/Preferences.html`). The migration must change *those*
  functions (not the adapter body) to read from
  `window.appDataStore.getPreferences()` instead of constructing a fresh
  `userPreferencesStore` / hitting `localStorage` directly.
- `appDataStore.getPreferences()` should return the same shape the panel already
  consumes (see §2 settings shape) — i.e. a snapshot of the
  `userPreferencesStore` values.
- The `appDataStore` must populate preferences **once** during `preloadAppData()`
  by calling `createUserPreferencesStore(...)` (or reusing the existing
  `userPreferencesStore` instance) and caching the snapshot. The panel no longer
  triggers the `localStorage` reads.

### 5.2 Keep everything else identical

- Adapter builder `_preferencesPanelBuildBodyHtml` (`PreferencesPanel.mjs:35`) —
  **unchanged** unless wrapping the output in `.rail-sheet` (§4.4). The builder
  only calls `window.getMarkup()`; swapping the source *inside* `getMarkup()` is
  invisible to the adapter.
- Event wiring (`window.wirePreferenceHandlers`, the Phase 141 upsell init) —
  **unchanged**.
- `mount` / `unmount` / `refresh` / `getContent` contract — **unchanged**.
- `props.section` tab preservation in `refresh` — **unchanged**
  (`PreferencesPanel.mjs:116-122`).
- `globalOpenPreferencesModal` monkeypatch — **unchanged**
  (`PreferencesPanel.mjs:142-151`).

### 5.3 Refresh wiring

- When a preference changes (user flips a toggle, edits an API key), the
  `userPreferencesStore` write should update `appDataStore`'s cached snapshot, and
  `appDataStore.subscribe()` should call the panel's `refresh()` if Preferences is
  the currently mounted inspector panel. No per-mount re-read of `localStorage`.

### 5.4 What NOT to do

- Do NOT move the inline styles into an external sheet — the panel (and its
  delegated `Preferences.html` markup) is intentionally self-contained; matches the
  other inspector panels.
- Do NOT add `import` statements — GAS include-pipeline gotcha (the file is
  inlined, not bundled). Access the store via `window.appDataStore`.
- Do NOT synthesize preference values — the store carries the real
  `locale`/`unit`/`pluginState`/`notificationPrefs` from `userPreferencesStore`;
  no faking or defaulting that contradicts the stored snapshot.
- Do NOT change the `role="switch"` + `aria-checked` + `tabindex="0"` toggle
  contract (§4.3/§4.6).

## 6. Acceptance for the migration

- [ ] `getMarkup()` / `wirePreferenceHandlers` read from `window.appDataStore.getPreferences()`,
      no fresh `userPreferencesStore` construction / `localStorage` read in the
      panel render path.
- [ ] `preloadAppData()` in `appDataStore` warms preferences once (reusing
      `createUserPreferencesStore` / the existing `userPreferencesStore` instance).
- [ ] Mockup UI/UX preserved: design tokens used (not raw `#f8fafc`/`#94a3b8`),
      `.pref-quick-card` hover state present, `.toggle` switch styled per
      `panels_overview_mockup.html:85-88`, drawer wrapped in `.rail-sheet` with
      working fullscreen toggle + `.sheet-condensed`/`.sheet-full-only` switch.
- [ ] Rendered markup equivalent for the same input data (same toggles, sections,
      API-key fields).
- [ ] Toggle flip + API-key edit + close + fullscreen + tab/section switch still
      work; `globalOpenPreferencesModal` still routes to the drawer.
- [ ] `shell.tests.js` (PreferencesPanel) still passes; add a store-backed test
      asserting the panel renders from `appDataStore.getPreferences()`.

## 7. Cross-references

- Preferences store: `src/stores/userPreferencesStore.js`
  (`createUserPreferencesStore`, frozen API at `userPreferencesStore.js:229-256`).
- Store: `src/stores/appDataStore.mjs`.
- Delegated markup/handlers: `src/components/Preferences.html`
  (`window.getMarkup`, `window.wirePreferenceHandlers`).
- Sibling panels following the same adapter pattern: `FavouritesPanel.mjs`,
  `GearClosetPanel.mjs`, `GearOptimizerPanel.mjs`, `CelestialOutlookPanel.mjs`,
  `PreferencesPanel.mjs`, `CrewPanel.mjs`, `ProfilePanel.mjs`,
  `LunarForecastPanel.mjs`, `WidgetPanel.mjs`, `MapPanel.mjs`, `SkytimePanel.mjs`,
  `StatsPanel.mjs`, `DiscoveryPanel.mjs`, `HistoryPanel.mjs`, `SetLocationPanel.mjs`.
- Mockup reference: `proposal/dashboard_mockup.html` (preferences sheet chrome:
  `2705-2800`; tokens: `467-474`, `638-675`, `678-690`, `883-890`),
  `proposal/panels_overview_mockup.html` (toggle switch: `85-88`; plugin toggles:
  `490-548`), `proposal/user_profile_mockup.html`.
