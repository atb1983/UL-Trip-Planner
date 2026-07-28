# Panel Implementation Pattern — HTML + JS Split vs. Monolithic .mjs

**Date:** 2026-07-28
**Status:** Proposal

---

## 1. The Two Patterns Currently in Use

### Pattern A: Legacy — HTML file with inline `<script>` and `<style>` (src/components/)

```
src/components/Foo.html
├── <style>       — component-scoped CSS
├── <template>    — static markup with <?!= include() ?> directives
└── <script>      — IIFE with _buildHtml(), mount(), unmount()
```

Used by 47 of 54 files in `src/components/`. Rendered via the build pipeline which resolves `<?!= include()>` directives and inlines everything into a flat HTML file.

**Pros:** Syntax highlighting for HTML, CSS separated from JS, build pipeline handles includes.  
**Cons:** Cannot mount dynamically (no `mount()` contract), tied to the legacy wizard flow, no `props` pattern.

### Pattern B: New — Monolithic .mjs with HTML as JS strings (src/panels/)

```
src/panels/BarPanel.mjs
├── IIFE
│   ├── _injectCss()      — injects <style> into document.head
│   ├── _buildHtml(props) — builds all markup as + concatenated strings
│   ├── mount(slotEl, props)
│   ├── unmount()
│   └── refresh(slotEl, props)
```

Used by all 26 files in `src/panels/`. No `.html` file exists. HTML is embedded inside JavaScript string literals.

**Pros:** Dynamic mounting, `props` pattern, fits the inspector slot contract.  
**Cons:** No HTML syntax highlighting, markup interleaved with logic, hard to spot missing closing tags, no template reuse.

---

## 2. Why the Monolithic .mjs Pattern Exists

The panel system was built for the **shell + inspector slot** architecture. The `mount(slotEl, props)` contract requires panels to be JavaScript callables, not HTML files. Some early panels (e.g., `PreferencesPanel`, `WeatherPanel`) tried using `.html` files and had to be refactored because they couldn't mount dynamically.

The build pipeline (`server/build-legacy-pipeline.js`) resolves GAS includes at build time. It doesn't compile `.html` files into modules that `.mjs` files can import. So when panels needed dynamic mounting, the path of least resistance was to put HTML inside `.mjs` strings.

---

## 3. What a Better Split Would Look Like

### 3.1 Option A: Separate template + logic files

```
src/panels/FavouritesPanel/
├── FavouritesPanel.html    — pure markup with {{placeholder}} slots
├── FavouritesPanel.mjs     — mount/unmount logic + event wiring
└── FavouritesPanel.css     — panel-specific styles
```

The `.html` file contains the template with placeholders:

```html
<div class="fav-root">
  <div class="sheet-condensed">
    <div class="fav-header">
      <div class="fav-header-icon">{{icon}}</div>
      <div class="fav-header-title">{{title}}</div>
    </div>
    <div class="fav-grid" id="fav-grid-placeholder"></div>
  </div>
  <div class="sheet-full-only">
    <div class="fav-toolbar">...</div>
    <div class="fav-grid" id="fav-grid-full-placeholder"></div>
  </div>
</div>
```

The `.mjs` file replaces placeholders and wires events:

```js
function mount(slotEl, props) {
  slotEl.innerHTML = compiledTemplate
    .replace('{{icon}}', props.icon || '⭐')
    .replace('{{title}}', props.title || 'Saved Favourites');

  populateGrid(slotEl, props.places);
  wireEvents(slotEl);
}
```

**Pros:** HTML separated from JS, syntax highlighting, easier to diff.  
**Cons:** Requires a template compiler or a way to load `.html` as a string in `.mjs`. Placeholder system is simple but limited.

### 3.2 Option B: Shared template helper with function composition

Instead of separate files, keep the `.mjs` but extract HTML generation into **pure functions** that can be composed:

```js
// Instead of one giant _buildHtml():
function mount(slotEl, props) {
  slotEl.innerHTML =
    createHeader({ icon: props.icon, title: props.title, subtitle: props.subtitle }) +
    createToolbar({ search: true, sort: true, filter: true }) +
    createGrid({ items: props.places, viewMode: 'grid' }) +
    createBulkBar();
  wireEvents(slotEl);
}
```

Each `create*()` function returns a small HTML string. Functions are pure (no side effects) and reusable across panels.

---

## 4. What Can Be Shared vs. What Must Stay Flexible

### 4.1 Strong candidates for sharing

| Component | Description | Flexible? | Notes |
|---|---|---|---|
| **Panel header** | Icon + title + subtitle + action buttons | Partial | Icon/title/subtitle change per panel, but layout is identical |
| **Toolbar** | Search input + sort/group/filter pills | Partial | Search always works the same, but filter options vary |
| **Grid card** | Image + badge + name + region + actions | Partial | Layout shared, content fields vary |
| **Table view** | Sortable columns with header/body rows | Partial | Column config varies per panel |
| **Category chips** | Horizontal pill row for filtering | No | Chips and their actions vary |
| **View toggle** | Grid/Table toggle button group | Yes | Identical across panels |
| **Bulk operations bar** | Select count + delete/cancel buttons | Yes | Identical across panels |
| **Empty state** | Icon + title + description | Partial | Icon and message vary |
| **Condensed stat boxes** | Small stat cards in condensed view | Partial | Content varies, layout shared |
| **Sub-panel inspector** | Edit/detail overlay triggered from card | Yes | Same everywhere |
| **"Open Full" button** | CTA to expand to fullscreen | Yes | Should be in shell chrome, not in panels |

### 4.2 Must stay flexible

| Element | Why it can't be shared |
|---|---|
| **Hero section** (DiscoveryPanel) | Completely different layout from other panels |
| **Map view** | Requires Leaflet/GL map initialization, not HTML |
| **Weather bar** (GearOptimizer) | Unique forecast pills with live data |
| **Emoji picker** (CrewPanel edit form) | Panel-specific interaction |
| **Weight slider** (CrewPanel) | Panel-specific input |

### 4.3 Smart defaults pattern

Shared components should provide sensible defaults that panels can override:

```js
// Shared—in a helper or base module:
function buildPanelHeader(opts) {
  opts = opts || {};
  var icon = opts.icon || '📋';
  var title = opts.title || 'Panel';
  var subtitle = opts.subtitle || '';
  var actions = opts.actions || '';

  // Default close + fullscreen buttons in actions slot
  if (!actions) {
    actions = '<button class="panel-fullscreen-btn">⛶</button>' +
              '<button class="panel-close-btn">✕</button>';
  }

  return '<div class="panel-header">' +
    '<div class="panel-header-icon">' + icon + '</div>' +
    '<div class="panel-header-title">' + title + '</div>' +
    (subtitle ? '<div class="panel-header-subtitle">' + subtitle + '</div>' : '') +
    '<div class="panel-header-actions">' + actions + '</div>' +
    '</div>';
}
```

Panels with a completely different layout (like MapPanel) simply don't call the shared function and build their own header.

---

## 5. Best Practices for Panel .mjs Files

### 5.1 Structure

Every panel should follow this structure, in order:

```js
(function () {
  'use strict';

  // 1. Constants
  var TAB_ID = 'favourites';
  var STORAGE_KEY = 'td_favourite_places';

  // 2. Pure helpers (no DOM, no side effects)
  function _esc(s) { ... }
  function _sortPlaces(a, b) { ... }

  // 3. Shared primitives (can be extracted later)
  function _buildPanelHeader(opts) { ... }
  function _buildToolbar(opts) { ... }
  function _buildGrid(items, renderer) { ... }

  // 4. Data layer
  function _readData() { ... }
  function _saveData(data) { ... }

  // 5. Panel-specific builders (may use shared primitives)
  function _buildGridCard(item, idx) { ... }
  function _buildTableRow(item, idx) { ... }
  function _buildHtml(props) { ... }

  // 6. CSS injection
  function _injectCss() { ... }

  // 7. Event wiring
  function _bindEvents(slotEl) { ... }

  // 8. Lifecycle
  function mount(slotEl, props) { ... }
  function unmount() { ... }
  function refresh(slotEl, props) { mount(slotEl, props); }

  // 9. Public API
  window.MyPanel = { mount: mount, unmount: unmount, refresh: refresh };
})();
```

### 5.2 HTML string guidelines

When HTML must be in JS strings:

```js
// ✅ GOOD — small focused functions, one template each
function _buildHeader(opts) {
  return '<div class="panel-header">' +
    '<span class="panel-header-icon">' + _esc(opts.icon) + '</span>' +
    '<span class="panel-header-title">' + _esc(opts.title) + '</span>' +
    '</div>';
}

// ❌ BAD — 200-line string function mixing HTML for multiple sections
function _buildHtml(props) {
  var html = '<div>' +
    // condensed header
    // condensed stats
    // condensed list
    // full header
    // full toolbar
    // full grid
    // full table
    // bulk bar
    // empty state
    '</div>';
  return html;
}
```

### 5.3 CSS guidelines

```js
// ✅ GOOD — inject once, use CSS classes everywhere
function _injectCss() {
  if (document.getElementById('my-panel-css')) return;
  var s = document.createElement('style');
  s.id = 'my-panel-css';
  s.textContent = '.my-root { ... } .my-header { ... } .my-grid { ... }';
  document.head.appendChild(s);
}

// ❌ BAD — inline styles that can't be overridden or themed
'<div style="padding:10px;margin:5px;font-size:12px;color:#fff">...</div>'
```

### 5.4 Re-rendering

```js
// ✅ GOOD — re-render on data change (the entire panel or just the relevant section)
function _refreshGrid(slotEl, items) {
  var container = slotEl.querySelector('.my-grid');
  if (container) container.innerHTML = items.map(_buildGridCard).join('');
}

// ✅ AVOID — full rebuild on every tiny change (fine for now, optimize later)
function mount(slotEl, props) {
  slotEl.innerHTML = _buildHtml(props);
  _bindEvents(slotEl);
}
```

### 5.5 Shared padding tokens

Instead of each panel defining its own padding:

```js
// Shared tokens (defined once, used by all panels):
var PADDING_CONDENSED = '16px 18px 12px';
var PADDING_FULL = '20px clamp(20px, 3vw, 48px) 32px';

// Panel usage:
'.my-condensed-section { padding: ' + PADDING_CONDENSED + '; }'
'.my-full-section { padding: ' + PADDING_FULL + '; }'
```

---

## 6. What About Completely Different Panels? (Map, Weather, etc.)

The architecture supports two tiers of panels:

### Tier 1: Standard panels (Favourites, Discovery, Crew, Gear Optimizer)
These follow the condensed/fullscreen pattern and use shared primitives for headers, toolbars, grids, and tables. They compose shared components and override where needed.

### Tier 2: Custom panels (Map, Weather, Skytime)
These have unique UIs that don't fit the shared layout. They skip the shared primitives entirely and build their own HTML:

```js
// MapPanel — completely custom, no condensed/fullscreen needed
function mount(slotEl, props) {
  slotEl.innerHTML = '<div id="map-container" style="width:100%;height:100%"></div>';
  initializeLeaflet(slotEl, props);
}
```

**The shared components are opt-in, not mandatory.** A panel that doesn't fit the pattern simply doesn't use them. This is enforced by keeping shared components as **importable functions** rather than a base class.

---

## 7. Recommendation: Start with Option B (Function Composition)

Don't create a separate build pipeline for `.html` templates yet. Instead:

| Step | What | Effort |
|---|---|---|
| **1** | Extract shared helper functions into a single `src/panels/_shared-panel.mjs` (or equivalent) that provides `_buildPanelHeader()`, `_buildToolbar()`, `_buildGridCards()`, `_buildTableView()` | 1 day |
| **2** | Update existing panels to use the shared helpers where appropriate | 2–3 days |
| **3** | Standardize padding tokens and remove per-panel padding to eliminate double-padding issues | 0.5 day |
| **4** | If template separation is still desired, add a lightweight template compiler to the build pipeline that resolves `{{placeholder}}` tokens from `.html` files | 1–2 days |

Step 1 alone would eliminate most of the alignment bugs because all panels would share the same header CSS, padding, and button placement.

---

## 8. Summary

| Concern | Current state | Target state |
|---|---|---|
| **HTML location** | Embedded in `.mjs` strings | Small, focused pure functions per section |
| **Shared components** | None — each panel reinvents headers, toolbars, grids | `_buildPanelHeader()`, `_buildToolbar()`, `_buildGridCards()` in a shared module |
| **Padding** | Each panel defines its own | Shared `PADDING_CONDENSED` / `PADDING_FULL` tokens |
| **CSS** | Injected per-panel via `_injectCss()` | Same pattern, but shared classes defined once |
| **Flexibility** | Full — any layout possible | Shared functions are opt-in. Maps/weather/skytime panels skip them entirely. |
