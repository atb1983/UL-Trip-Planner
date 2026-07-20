# Panel Architecture — Reference Guide for AI Agents

> **Purpose:** This document explains the reusable pattern used to build inspector-slot panels in the UL Trip Planner app. Follow this guide to create new panels or extend existing ones.

---

## 1. Overview

Panels are full-screen overlays that render into the shell's inspector slot. They follow a shared pattern across the codebase:

| Panel | File | Status |
|-------|------|--------|
| WidgetsPanel | `src/components/WidgetsPanel.html` | Original reference |
| DiscoveryPanel | `src/panels/DiscoveryPanel.mjs` | Following this pattern |
| FavouritesPanel | `src/panels/FavouritesPanel.mjs` | Following this pattern |

---

## 2. Mount Contract

Every panel MUST expose this shape on `window`:

```js
window.YourPanel = {
  mount(slotEl, props),   // Render into the slot element
  unmount(),              // Clean up timers, subscriptions, state
  refresh(slotEl, props), // Re-mount (usually calls mount)
  getContent(props)       // Return HTML string (for tests/previews)
};
```

Panels are registered in `src/views/index-shell.html`:

```html
<?!= include('src/panels/YourPanel.mjs'); ?>

<script type="module">
  if (window.YourPanel) {
    window.globalRightInspector.registerPanel('your-id', window.YourPanel);
  }
</script>
```

---

## 3. File Structure

A full-featured panel `.mjs` file follows this structure:

```
1. JSDoc header comment
2. IIFE wrapper: (function () { 'use strict'; ... })()
3. Constants (keys, category mappings, filter options)
4. State variables (module-level, not function-local)
5. Persistence helpers (_loadState, _saveViewState, _saveCollapse)
6. Escape helpers (_esc for HTML, _escAttr for attributes)
7. Data layer (_readPlaces, _readHome, _haversineKm, _thumbForPlace, _catForPlace)
8. Category/visual mappings (CAT_HERO, CAT_ACCENT — gradient + accent color per category)
9. Data processing (_buildPlaceList, _filterAndSort)
10. Build helpers (_buildCategoryChips, _buildGridCard, _buildListRow)
11. Empty/no-match states (_buildEmptyState, _buildNoMatchState)
12. Preview sidebar (_buildPreviewSidebar, _renderPreview, _clearPreview)
13. Main build (_buildHtml — returns { html, raw, list })
14. Soft refresh (_softRefresh — innerHTML replace + rebind)
15. Event binding (_bindEvents — all click/hover/sort/filter handlers)
16. CSS injection (_injectCss — inject <style> once, scoped to .xxx-root)
17. Mount/unmount (mount, unmount)
18. Window export
```

---

## 4. State Management

**Module-level state** (NOT function-local) — critical for correctness:

```js
var _view = 'grid';           // 'grid' | 'list'
var _activeCat = 'all';       // Active category filter
var _sortField = 'distance';  // 'distance' | 'name'
var _sortDir = 'asc';         // 'asc' | 'desc'
var _searchFilter = '';       // Current search query
var _collapsedGroups = {};    // { categoryName: true/false }
var _pinnedId = null;         // ID of pinned preview card
var _previewTimer = null;     // Debounce timer reference
```

**Why module-level?** `_softRefresh()` replaces all DOM via `innerHTML = ...`, then rebinds events. Function-local state would be lost. Module-level state survives soft refreshes.

---

## 5. Persistence Pattern

Every filter/sort/view preference persists to localStorage:

```js
// Keys
var VIS_KEY = 'td_xxx_view';        // View mode
var CAT_KEY = 'td_xxx_category';    // Active category
var SORT_KEY = 'td_xxx_sort';       // Sort { field, dir }
var COLLAPSE_KEY = 'td_xxx_collapsed'; // Collapsed groups

// Load on module init
function _loadState() {
  try {
    if (!window.localStorage) return;
    var v = localStorage.getItem(VIS_KEY);
    if (v === 'list' || v === 'grid') _view = v;
    // ... etc
  } catch (_) {}
}
_loadState(); // Call immediately

// Save after every interaction
function _saveViewState() {
  try {
    localStorage.setItem(VIS_KEY, _view);
    localStorage.setItem(CAT_KEY, _activeCat);
    localStorage.setItem(SORT_KEY, JSON.stringify({ field: _sortField, dir: _sortDir }));
  } catch (_) {}
}
```

**When to save:** Call `_saveViewState()` in every filter/sort/view change handler. Call `_saveCollapse()` in group head click handlers.

---

## 6. The Soft Refresh Pattern

> ⚠️ **IMPORTANT:** Despite its name, `_softRefresh()` is a **hard** `innerHTML` replacement
> that trashes ALL DOM state and event listeners. It works for read-only panels
> (DiscoveryPanel) because every filter/sort/view interaction triggers a full
> rebuild. For panels with forms or drawers (FavouritesPanel), you MUST guard
> `_softRefresh()` against running while the form is open — see §6.2 below.

Instead of remounting the entire panel (which loses DOM state), filters/sort/search trigger a "soft refresh":

```js
function _softRefresh(container, props) {
  if (!container) return;
  var result = _buildHtml(props);        // Rebuild HTML
  container.innerHTML = result.html;     // Replace DOM
  _bindEvents(container, props, result); // Rebind ALL handlers
  
  // Restore pinned preview if it survived
  if (_pinnedId) {
    var el = container.querySelector('[data-xxx-card="' + _pinnedId + '"]');
    if (el) { /* re-render preview */ }
    else _pinnedId = null;
  }
}
```

This is called from every filter/sort/search handler instead of `mount()`.

### 6.1 Pattern Evolution

The name "soft refresh" is historical — it originated in WidgetsPanel where
toggling a widget's visibility mutated a single DOM element without re-render.
When this pattern was ported to DiscoveryPanel and FavouritesPanel, it became
a full `innerHTML` replacement plus `_bindEvents()` rebind. Future panels
should consider true DOM mutations (add/remove classes, toggle visibility)
for simpler interactions and reserve `_softRefresh` for filter/sort/search
changes that structurally alter the grid.

### 6.2 Form Guard (required for panels with drawers/forms)

If your panel has an add/edit form or drawer, add a guard at the top of
`_softRefresh()` to skip re-render when the form is open:

```js
function _softRefresh(container, props) {
  if (!container) return;
  // Guard: skip re-render if edit drawer is open to preserve unsaved input
  var drawer = container.querySelector('#xxx-drawer');
  if (drawer && drawer.classList.contains('open')) return;
  // ... normal soft refresh continues
}
```

This prevents the `innerHTML` replacement from wiping partially-filled form
fields when the user changes a filter while editing.

---

## 7. CSS-Driven Dual-Pane Pattern (sheet-condensed + sheet-full-only)

> **Canonical example:** `src/panels/PreferencesPanel.mjs`, `src/panels/DiscoveryPanel.mjs`

This is the recommended pattern for panels that have both a compact rail view and a
full-screen expanded view. It's pure CSS — no JS state sync, no soft-refresh on toggle,
no `_isFullScreen` variable.

### 7.1 How it works

Both views are rendered into the DOM at mount time, wrapped in two divs:

```html
<div class="dp-root">
  <div class="sheet-condensed">
    <!-- Compact/minimal view for the 420px rail -->
  </div>
  <div class="sheet-full-only">
    <!-- Full view: hero banner + search + filters + grid + preview -->
  </div>
</div>
```

Shell CSS (in `src/shell/chrome/Shell.html`) controls which one is visible:

```css
.sheet-full-only  { display: none; }
.rail-sheet-wrapper.fullscreen .sheet-condensed   { display: none; }
.rail-sheet-wrapper.fullscreen .sheet-full-only   { display: block; }
```

### 7.2 Button behavior

| Button | Action |
|--------|--------|
| "See All" / "Open Full" (in condensed) | Adds `.fullscreen` class to `.rail-sheet-wrapper` |
| "‹" collapse (in full view hero) | Removes `.fullscreen` from `.rail-sheet-wrapper` |
| ⛶ (InspectorSlot rail-sheet-full button) | Toggles `.fullscreen` — already wired by InspectorSlot |

**None of these buttons call `_softRefresh()`** — CSS handles the toggle instantly.

### 7.3 What NOT to do

- ❌ Do NOT check `wrapper.classList.contains('fullscreen')` in `mount()` to decide which view to render — render both
- ❌ Do NOT re-wire the ⛶ button with `addEventListener` + `setTimeout` hacks — the Shell CSS handles it
- ❌ Do NOT use a `_isFullScreen` JS state variable — the wrapper's `.fullscreen` class IS the state
- ❌ Do NOT call `_softRefresh()` from fullscreen toggle handlers — it destroys DOM state unnecessarily

### 7.4 Migration from the old pattern

If your panel currently:
1. Checks fullscreen state in `mount()` and renders ONE view
2. Re-wires the ⛶ button with `setTimeout` to re-mount
3. Stores fullscreen state in a JS variable

Convert it by:
1. Build both `.sheet-condensed` and `.sheet-full-only` HTML in `_buildHtml()` (or `mount()`)
2. Set `slotEl.innerHTML` to both divs at once
3. Wire event handlers for BOTH views (they're always in the DOM)
4. Remove the ⛶ listener hack
5. "Open Full" / "Collapse" buttons just add/remove `.fullscreen` on the wrapper
6. Filter/sort/search handlers still call `_softRefresh()` to rebuild content

### 7.5 Panel status

| Panel | Pattern | Notes |
|-------|---------|-------|
| PreferencesPanel | ✅ CSS dual-pane | Canonical reference |
| DiscoveryPanel | ✅ CSS dual-pane | Converted from old JS-state pattern |
| WidgetPanel | ✅ CSS dual-pane | Converted from old conditional-render pattern |
| FavouritesPanel | ⚠️ Full-only | No condensed view yet — add one before converting |

---

## 8. CSS Injection

CSS is injected once via `document.createElement('style')`, scoped under a root class:

```js
var _cssInjected = false;
function _injectCss() {
  if (_cssInjected) return;
  if (typeof document === 'undefined') return;
  _cssInjected = true;
  var style = document.createElement('style');
  style.id = 'xxx-panel-styles';
  style.textContent = [
    '.xxx-root { ... }',
    '.xxx-header { ... }',
    // ... all CSS rules joined with newlines
  ].join('\n');
  document.head.appendChild(style);
}
```

**Rules:** All selectors MUST start with the panel's root class (`.dp-`, `.fav-`, etc.). Never use generic selectors. Responsive `@media` queries go inside the `.join()` block.

### 8.1 Design Tokens Reference

All CSS in panels MUST use the app's design tokens via CSS custom properties. The canonical
token definitions live in `src/styles/styles/_tokens.css`. Do NOT hardcode raw hex values —
always use `var(--token, fallback)`.

| Purpose | Token | Fallback |
|---------|-------|----------|
| Primary accent | `--accent` | `#06b6d4` |
| Success / enabled | `--success` | `#10b981` |
| Warning / Pro | `--warning` | `#f59e0b` |
| Danger / destructive | `--critical` | `#ef4444` |
| Text primary | `--text-primary` | `#f8fafc` |
| Text secondary | `--text-secondary` | `#94a3b8` |
| Text tertiary | `--text-tertiary` | `#64748b` |
| Borders (subtle) | `--border-mockup` | `rgba(255,255,255,0.08)` |
| Borders (strong) | `--border-strong` | `rgba(255,255,255,0.12)` |
| Card surface | `--card` | `#111a2e` |
| Glass surface | `--glass` | `rgba(15,23,42,0.55)` |
| Glass strong | `--glass-strong` | `rgba(7,10,19,0.75)` |
| Radius small | `--radius-sm` | `8px` |
| Radius default | `--radius` | `12px` |
| Radius large | `--radius-lg` | `16px` |
| Radius x-large | `--radius-xl` | `20px` |

**Token workflow:**
1. Edit tokens in `src/styles/styles/_tokens.css`
2. Run `npm run sync:styles` to regenerate `src/styles/Styles.html`
3. The build pipeline (`npm run build`) inlines them into `public/index.html`
4. Tokens are available to ALL rendered surfaces via `:root` custom properties

**Hex fallback pattern:** Every `var()` MUST include a fallback:
```css
/* ✅ Correct */
color: var(--text-primary, #f8fafc);
border: 1px solid var(--border-mockup, rgba(255,255,255,0.08));

/* ❌ Wrong — no fallback */
color: var(--text-primary);
```

**Legacy palette — DO NOT USE:** These hex values are the pre-reskin flat-UI colors and
are explicitly banned by the UI kit audit:
- `#3498db` (blue), `#2ecc71` (green), `#f1c40f` (yellow), `#e74c3c` (red)
- `#5dade2`, `#00f2fe`, `#9b59b6` (use `--accent-purple`), `#f39c12` (use `--warning`)

---

## 9. Grid Card Pattern

Each card follows this HTML structure:

```html
<div class="xxx-card" data-xxx-card="id" data-name="..." data-cat="..." data-index="0"
     role="button" tabindex="0" aria-label="...">
  <!-- Category-colored hero area (110px) -->
  <div class="xxx-card-hero" style="background: CAT_HERO[mapped]">
    <span class="xxx-card-badge" style="background: CAT_ACCENT[mapped]">Category</span>
    <span class="xxx-card-emoji">🏔️</span>
  </div>
  <!-- Card body -->
  <div class="xxx-card-body">
    <div class="xxx-card-name">Place Name</div>
    <div class="xxx-card-loc">📍 Region, Country</div>
    <div class="xxx-card-dist"><span class="xxx-dist-num">3.2</span><span class="xxx-dist-unit">km</span></div>
    <div class="xxx-card-tags"><span class="xxx-tag">Tag</span></div>
  </div>
</div>
```

**Data attributes:** Every card MUST have `data-xxx-card`, `data-name`, `data-cat`, `data-index`, `data-lat`, `data-lon` — these are read by event handlers.

---

## 10. Preview Sidebar Pattern

A 240px right panel that shows detail on hover (280ms debounce) and pins on click:

```js
function _buildPreviewSidebar() {
  return '<div class="xxx-preview" id="xxx-preview">'
    + '<div class="xxx-preview-placeholder" id="xxx-preview-placeholder">'
    + '  <span class="xxx-pv-empty-ico">👆</span>'
    + '  <span class="xxx-pv-empty-text">Hover or click to preview</span>'
    + '</div>'
    + '<div class="xxx-preview-content hidden" id="xxx-preview-content">'
    + '  <!-- Preview content: hero, name, loc, distance, tags, actions -->'
    + '</div>'
    + '</div>';
}
```

**Hover handler pattern:**
```js
card.addEventListener('mouseenter', function () {
  if (_pinnedId) return;  // Don't override pinned preview
  clearTimeout(_previewTimer);
  _previewTimer = setTimeout(function () {
    _renderPreview(container, data);
  }, 280);  // 280ms debounce
});

card.addEventListener('mouseleave', function () {
  if (_pinnedId) return;
  clearTimeout(_previewTimer);
  _previewTimer = setTimeout(function () {
    _clearPreview(container);
  }, 120);
});

card.addEventListener('click', function (e) {
  // Ignore clicks on action buttons inside the card
  if (e.target.closest('[data-xxx-edit]') || e.target.closest('[data-xxx-delete]')) return;
  // Toggle pin
  if (_pinnedId === card.dataset.xxxCard) {
    _pinnedId = null;
    _clearPreview(container);
  } else {
    _pinnedId = card.dataset.xxxCard;
    _renderPreview(container, data);
  }
});
```

---

## 11. Category Filter Chips

Dynamic chips built from actual data:

```js
function _buildCategoryChips(list) {
  var cats = {};
  for (var i = 0; i < list.length; i++) {
    var c = list[i].cat;
    cats[c] = (cats[c] || 0) + 1;
  }
  var keys = Object.keys(cats).sort();
  var html = '<span class="xxx-chip' + (_activeCat === 'all' ? ' on' : '') + '" data-xxx-cat="all">All</span>';
  for (var k = 0; k < keys.length; k++) {
    html += '<span class="xxx-chip' + (_activeCat === keys[k] ? ' on' : '') + '" data-xxx-cat="' + _escAttr(keys[k]) + '">'
      + _esc(keys[k]) + ' <em>' + cats[keys[k]] + '</em></span>';
  }
  return html;
}
```

**Click handler:**
```js
chip.addEventListener('click', function () {
  _activeCat = chip.dataset.xxxCat;
  _saveViewState();
  _softRefresh(container, props);
});
```

---

## 12. Category → Visual Mapping

Each category has a hero gradient and an accent color:

```js
var CAT_HERO = {
  'Peak': 'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
  'Lake': 'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
  'Camp': 'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
  'Trail': 'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
  'Forest': 'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
  'Desert': 'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
  'Beach': 'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
  'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
  'Other': 'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
};

var CAT_ACCENT = {
  'Peak': 'rgba(139,92,246,1)',
  'Lake': 'rgba(6,182,212,1)',
  // ... same keys, solid colors for badges
};
```

**Category detection** uses the existing `_thumbForPlace()` function to map emojis to categories:

```js
function _catForPlace(p) {
  if (p.category) return p.category;  // Explicit category wins
  var thumb = _thumbForPlace(p);
  if (thumb === '🏔️') return 'Peak';
  if (thumb === '🏞️') return 'Lake';
  if (thumb === '🌲') return 'Trail';
  // ... etc
  return 'Other';
}
```

---

## 13. Empty + No-Match States

Two distinct states rendered in `_buildHtml()`:

```js
if (list.length === 0) {
  if (total === 0) {
    html += _buildEmptyState();   // No data at all
  } else {
    html += _buildNoMatchState(); // Filters eliminated all results
  }
}
```

**Empty state** shows a gradient hero circle + animated icon + CTA button.
**No-match state** shows a search icon + "Clear Filters" button that resets all filters.

---

## 14. Grouped Grid Pattern

When `_activeCat === 'all'`, grid cards are grouped by category:

```js
if (_activeCat === 'all') {
  var groups = {};
  for (var i = 0; i < list.length; i++) {
    if (!groups[list[i].cat]) groups[list[i].cat] = [];
    groups[list[i].cat].push(list[i]);
  }
  var keys = Object.keys(groups).sort();
  for (var k = 0; k < keys.length; k++) {
    var collapsed = _collapsedGroups[keys[k]];
    html += '<div class="xxx-grid-section' + (collapsed ? ' collapsed' : '') + '">'
      + '<div class="xxx-grid-section-head" data-xxx-group-head="...">'
      + '  <span class="xxx-gsh-label">Category</span>'
      + '  <span class="xxx-gsh-count">N</span>'
      + '  <span class="xxx-gsh-chevron">▾</span>'
      + '</div>'
      + '<div class="xxx-grid-section-cards">'
      + '  <!-- cards -->'
      + '</div></div>';
  }
}
```

**Collapse CSS:** `.xxx-grid-section.collapsed .xxx-grid-section-cards { display: none; }`
**Chevron CSS:** `.xxx-grid-section.collapsed .xxx-gsh-chevron { transform: rotate(-90deg); }`

---

## 15. Conventions Checklist

When creating a new panel, follow these rules:

- [ ] **IIFE wrapper** — `(function () { 'use strict'; ... })()` — NO import/export
- [ ] **Window-attached** — `window.YourPanel = { mount, unmount, refresh, getContent };`
- [ ] **Module-level state** — NOT inside functions; survives soft refreshes
- [ ] **`_esc` / `_escAttr`** — always escape user data in HTML/attributes
- [ ] **Scoped CSS** — all selectors prefixed with panel root class (`.xxx-`)
- [ ] **CSS injected once** — `_cssInjected` flag + `document.head.appendChild(style)`
- [ ] **Design tokens** — use `var(--glass-strong)`, `var(--border-mockup)`, `var(--accent)`, `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`, `var(--radius-lg)`, hex fallbacks
- [ ] **Outfit headings** — `font-family: "Outfit", sans-serif; font-weight: 850`
- [ ] **Inter body** — `font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased`
- [ ] **`data-xxx-card` attributes** — every card has name, cat, index, lat, lon
- [ ] **`role="button" tabindex="0"`** — on all clickable card elements
- [ ] **`aria-label`** — on all icon-only buttons and cards
- [ ] **View toggle** — grid/list with localStorage persistence
- [ ] **Search** — as-you-type, filters happen in `_filterAndSort()`
- [ ] **Preview sidebar** — 280ms debounce hover, click to pin, action buttons
- [ ] **Empty state** — gradient hero + animated icon
- [ ] **No-match state** — "Clear Filters" action
- [ ] **Footer** — showing N of M count
- [ ] **Responsive** — `@media (max-width: 900px)` 2-col, `@media (max-width: 600px)` 1-col
- [ ] **Reduced motion** — `@media (prefers-reduced-motion: reduce)` disables animations
- [ ] **LocalStorage persistence** — view, category, sort, collapsed groups
- [ ] **Soft refresh** — filters/sort/search replace innerHTML + rebind, not full remount

---

## 16. UI Kit Compliance

The project has a **shared UI kit** — a set of reusable primitives that all panels and
components MUST use instead of reinventing their own. The kit is enforced by the audit
tool at `scripts/audit-uikit.mjs`.

### 16.1 What the audit checks

| Check | Rule | Why |
|-------|------|-----|
| `.at-badge` / `.ul-ico` CSS | Must live ONLY in `src/styles/Styles.html` — never redefined in a component | Prevents style drift (one component changing the badge for everyone) |
| Icon glyphs | No raw Unicode icon glyphs inlined in JS/HTML — use `UL_ICONS.<name>` or `globalIconSpan()` | Ensures icons are tokenized and can be themed/swapped centrally |
| Legacy palette | No `#3498db`, `#2ecc71`, `#f1c40f`, `#e74c3c`, `#00f2fe`, `#9b59b6`, `#f39c12` | Prevents pre-reskin flat-UI colors from creeping back in |
| Duplicated shared classes | No redefining `.widget`, `.at-badge`, or other shared primitives inside components | Keeps the single source of truth in `src/styles/` |

### 16.2 How to verify

```bash
npm run audit:uikit
```

This runs as part of `npm run check:all` (the comprehensive pre-merge check suite that
includes all audits: uikit, dashboard-ux, i18n-dict, html-orphans, window-namespace,
localstorage-namespace, mockup-parity, and more). Run `check:all` before declaring a
panel "done" to catch everything in one pass.

### 16.3 Panel-specific UI kit rules

- **Never** add `style="..."` attributes that duplicate a token value — use the class + token pattern
- **Never** inline an icon glyph (e.g., `'🔔'`) in JS string templates — use the icon map
- **Never** copy a shared badge/button/toggle class into your panel's CSS — reference it from the global stylesheet
- If you need a custom variant of a shared primitive (e.g., a differently-sized badge), use a
  component-scoped modifier class (e.g., `.dp-special-badge`) that extends but doesn't redefine
  the shared class

### 16.4 Design token colors in component CSS

The full token table is in §7.1 above. Quick reference for panel work:

```css
/* ✅ Use these in your injected CSS */
var(--accent, #06b6d4)           /* Primary accent (cyan) */
var(--success, #10b981)          /* Success / enabled (green) */
var(--text-primary, #f8fafc)     /* Main text */
var(--text-secondary, #94a3b8)   /* Subdued text */
var(--text-tertiary, #64748b)    /* Hint text */
var(--border-mockup, rgba(255,255,255,0.08))  /* Subtle borders */
var(--glass-strong, rgba(7,10,19,0.75))       /* Card backgrounds */
var(--radius-lg, 16px)           /* Card corner radius */

/* For tinted backgrounds, use the token's RGB triple: */
background: rgba(6,182,212,0.16); /* --accent cyan at 16% opacity */
background: rgba(16,185,129,0.12); /* --success green at 12% opacity */
```

---

## 17. AI Agent Workflow — Building a Panel End-to-End

This section is written for AI coding agents (Freebuff, Claude Code, Cursor, etc.) to
follow when asked to create or rewrite a panel.

### 17.1 Step-by-step workflow

1. **Read the reference** — open `DiscoveryPanel.mjs` (simplest pattern) or `FavouritesPanel.mjs` (with form/drawer)
2. **Understand the data** — read the existing business logic (RPC calls, localStorage keys, appDataStore subscriptions) before copying
3. **Define your prefix** — pick a unique 2-3 char CSS prefix (e.g., `dp-`, `fav-`, `wx-`) and use it everywhere
4. **Build the file** — follow the file structure in §3, using the patterns in §7–§13
5. **Inject CSS** — scoped CSS injected once via `_cssInjected` flag, all selectors start with your prefix
6. **Register** — add the `<?!= include(...)?>` + `registerPanel(...)` in `src/views/index-shell.html`
7. **Build** — run `npm run build` and verify `public/index.html` reflects your changes
8. **Audit UI kit** — run `npm run audit:uikit` (zero failures required)
9. **i18n pass** — see §16.2 below
10. **Code review** — spawn code-reviewer-deepseek on the diff

### 17.2 i18n Pass (REQUIRED before merge)

Every panel MUST go through an i18n pass. The app uses an inline `i18nDict` pattern:

1. **Add keys** — Inspector-slot panels (Discovery, Favourites, Map, etc.) add keys to
   `src/views/index-shell.html`'s inline `window.i18nDict` literal. View-level panels
   (DashboardView widgets, ActiveTripView inspector panels) add keys to their own HTML
   file's inline script block. All keys follow the flat-key convention:
   `'discovery.hero.heading'` with `en` + `es` values.
2. **Markup** — add `data-i18n="discovery.hero.heading"` attributes to static text elements
3. **Dynamic text** — for JS-generated text (card names, counts, labels), call
   `window.i18n.t(key)` or pass locale through props chain: `props.locale` → template strings
4. **Verify** — toggle the language badge in the app and confirm ALL panel text switches
   between English and Spanish. See `src/views/index-shell.html`'s `globalReapplyI18n()` —
   it merges `window.i18nDict` into the bridge dict for the textContent walker.

**Important:** `globalReapplyI18n()` only sees `window.i18nDict` if it was populated by
an inline script block that ran BEFORE the reapply call. For inspector-slot panels,
`index-shell.html`'s inline script populates `window.i18nDict` before the language badge
click handler fires, so the merge works. For view-level panels, the view's own HTML file
populates `window.i18nDict` — make sure it's loaded before `globalReapplyI18n()` runs.

**Hardcoded English is the #1 audit failure for new panels.** The current panels
(DiscoveryPanel, FavouritesPanel) have hardcoded English strings as of their initial
rewrite — these need i18n passes to match the rest of the app.

### 17.3 Verification checklist for AI agents

Before declaring a panel "done," run through this:

- [ ] `npm run build` passes
- [ ] `npm run audit:uikit` passes (zero failures)
- [ ] Panel renders in the inspector slot (click the rail tab)
- [ ] All filter/sort/view interactions work without console errors
- [ ] Preview sidebar hover/click/pin works
- [ ] Empty state and no-match state both render correctly
- [ ] Grid section collapse persists to localStorage
- [ ] Responsive: 3-col → 2-col at 900px, → 1-col at 600px
- [ ] i18n: all visible text has `data-i18n` or dynamic locale-aware strings
- [ ] No hardcoded legacy palette colors (`grep -n '3498db\|2ecc71\|f1c40f' src/panels/YourPanel.mjs` returns zero)
- [ ] No `import` / `export` statements (GAS include-pipeline gotcha)
- [ ] `window.YourPanel` exposes `{ mount, unmount, refresh, getContent }` exactly
