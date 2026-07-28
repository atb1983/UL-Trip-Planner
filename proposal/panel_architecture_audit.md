# Panel Architecture Audit — Sidebar → Right Panel → Fullscreen Flow

**Date:** 2026-07-28
**Status:** Audit / Analysis

---

## 1. Executive Summary

The dashboard → sidebar button → right inspector panel → fullscreen flow is **architecturally sound in concept** but has **6 structural issues** that consistently cause alignment bugs, button misplacements, and mockup drift in practice. The root cause is not CSS skill — it's that the architecture pushes layout responsibility into each panel individually instead of providing shared primitives.

---

## 2. Current Architecture (How It Works)

### 2.1 The Shell Grid

`src/shell/chrome/Shell.html` defines a 4-row × 3-column CSS grid:

```
grid-template-rows:    34px auto 1fr 28px
grid-template-columns: 56px 1fr auto
grid-template-areas:
  "topbar  topbar  topbar"
  "header  header  header"
  "rail    canvas  inspector"
  "footer  footer  footer"
```

The inspector column (`#shell-inspector`) is `width: 0` by default and transitions to `width: min(480px, 92vw)` when `.inspector-open` is added.

### 2.2 The Inspector Slot

`src/shell/InspectorSlot.mjs` manages the right panel lifecycle:

1. `mountPanel(panelId)` → creates rail-sheet-wrapper chrome → calls `panel.mount(body)`
2. `_ensureSheetChrome()` injects the rail-sheet-wrapper HTML (header with close/fullscreen buttons, body)
3. Panel renders its HTML into `.rail-sheet-body`
4. `open()` adds `.inspector-open` to slide in the panel

### 2.3 The Condensed + Fullscreen Pattern

Each panel generates HTML containing two sections:

```html
<div class="sheet-condensed">
  <!-- Compact view for 480px inspector -->
</div>
<div class="sheet-full-only">
  <!-- Full view for expanded/fullscreen -->
</div>
```

CSS in `Shell.html` controls visibility:

```css
.sheet-full-only { display: none; }           /* hidden by default */
.rail-sheet-wrapper.fullscreen .sheet-condensed { display: none; }  /* hidden in fullscreen */
.rail-sheet-wrapper.fullscreen .sheet-full-only { display: block; }  /* shown in fullscreen */
```

The "Open Full" button in each panel toggles `.fullscreen` on `.rail-sheet-wrapper`.

---

## 3. The 6 Structural Issues

### Issue 1: No shared panel primitives — every panel reinvents the header

Each panel builds its own header HTML with different margins, font sizes, icon sizes, and spacing:

| Panel | Header padding | Font size | Icon size | Open-full button style |
|---|---|---|---|---|
| FavouritesPanel | 14px 16px 10px | 15px title | 22px emoji | `panel-open-full-btn` class |
| DiscoveryPanel | 18px 20px 10px | 26px title | 50px hero icon | Same class, different position |
| GearOptimizerPanel | 16px 16px 10px | 16px title | 40px icon | Custom button style |
| CrewPanel | 14px 16px 10px | 22px emoji | — | Same class |

**Result:** When a mockup changes the header layout, every panel must be updated individually. Inconsistencies accumulate.

### Issue 2: Panel HTML is generated as one big string — no component reuse

Every panel builds its entire HTML as JavaScript string concatenation:

```js
html = '<div class="disc-root">' +
  '<div class="sheet-condensed">' +
  '<div class="disc-condensed">' +
  // ... hundreds of lines
  '</div></div></div>';
```

This means:
- The condensed view and full view are mixed in the same function
- Both views exist in the DOM simultaneously (just hidden via CSS)
- Event listeners from mount() reference elements in both views
- No ability to lazy-load the full view content

### Issue 3: CSS class toggle hides/shows content but doesn't re-render JS

When the user clicks "Open Full", the ONLY thing that happens is:

```js
wrapper.classList.add('fullscreen');
```

The panel's JS code does NOT re-run. This means:
- Event listeners are still attached to the same elements (which are now in the visible fullscreen context)
- Any JS-driven layout (e.g., setting heights, positioning) ran during mount() and is stale for fullscreen
- The panel doesn't know whether it's in condensed or fullscreen mode

**This is a fundamental architectural gap.** A state change (condensed → fullscreen) should trigger the panel to re-render for the new viewport.

### Issue 4: Position:fixed inside a grid cell

The `.rail-sheet-wrapper` uses `position: fixed; inset: 0` but lives inside `#shell-inspector` (a CSS grid cell). This creates complexity:

```
#shell-inspector (grid cell, width transitions 0→480px)
  └── .rail-sheet-wrapper (position: fixed, covers entire viewport)
       └── .rail-sheet-panel (width: min(480px, 92vw), slides in from right)
```

The `position: fixed` is necessary for the fullscreen mode (100vw), but in the condensed (inspector) mode it means the wrapper is fixed to the viewport while its parent is constrained to the grid cell. When `.inspector-open` is active, both work together, but the layering is fragile.

### Issue 5: Each panel implements its own condensed → fullscreen transition

The "Open Full" button wiring is duplicated in every panel:

```js
// FavouritesPanel.mjs
cta.addEventListener('click', function () {
    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper) wrapper.classList.add('fullscreen');
});

// DiscoveryPanel.mjs — same pattern
cta.addEventListener('click', function () {
    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper) wrapper.classList.add('fullscreen');
});
```

This is repeated identically in 5+ panels. If the selector or class name changes, every panel needs updating.

### Issue 6: Padding is applied at multiple levels, doubling up

The `.rail-sheet-body` has `padding: 18px 20px 28px` in `Shell.html`. But each panel also defines its own padding for the condensed and full views:

```
Rail-sheet-body (padding: 18px 20px 28px)
  └── Panel .disc-condensed (also padding: 14px 16px 10px)
       └── Panel .disc-full (also padding: 16px 20px 24px)
```

In fullscreen mode, the padding doubles: `rail-sheet-body` fullscreen padding + panel padding. Panels have to "know about" the shell's padding and compensate, which they do inconsistently.

---

## 4. How These Issues Cause the Bugs You've Seen

| Bug | Root cause |
|---|---|
| **Button misalignments** | Each panel builds its own header → different margins/padding per panel. Changing a mockup button position requires editing every panel individually. |
| **Content shifts when toggling fullscreen** | No JS re-render on fullscreen toggle. Elements that were positioned for 480px are suddenly at 100vw. |
| **Condensed view doesn't match mockup** | The condensed view lives inside a 480px panel, but panels apply their own padding inside `.rail-sheet-body` which already has padding. Double-padding compresses content. |
| **Elements overlapping or clipped** | Position:fixed wrapper inside a grid cell creates unpredictable stacking. Different panels have different z-index expectations. |
| **Open Full button in wrong position** | The button is part of each panel's HTML string, placed at a different position in each panel's layout. There's no standardized "open full" button position. |

---

## 5. Proposed Fix

### 5.1 Add a `RailMountedPanel` base pattern

Every panel that follows the condensed/fullscreen pattern should implement a consistent interface:

```js
// Shared contract — each panel provides:
window.FavouritesPanel = {
  mount: mount,
  unmount: unmount,
  refresh: refresh,
  getCondensedContent: function () { /* returns HTML for 480px view */ },
  getFullContent: function () { /* returns HTML for fullscreen view */ },
};
```

The `InspectorSlot` (or a shell component) would render the appropriate content based on mode, eliminating double-padding and removing the CSS toggle pattern.

### 5.2 Move the condensed → fullscreen toggle to the shell

The shell already has a `.rail-sheet-full` button in `_ensureSheetChrome()`. Instead of each panel having its own "Open Full" button, the shell's existing fullscreen button should be the canonical toggle. Panels don't need their own "Open Full" button at all — the header chrome already provides it.

### 5.3 Standardize panel headers

Create a shared `_buildPanelHeader(icon, title, subtitle, actions)` function that all panels use. This would be a module-level helper (like `_esc()`) that every panel imports or defines. It would produce a consistent header with:

- 14px padding on all sides
- Emoji icon at 24px
- Title at 16px / 800 weight / Outfit font
- Subtitle at 11px / text-secondary color
- Action buttons slot (for the fullscreen toggle)

### 5.4 Re-render on fullscreen toggle

When the fullscreen class is toggled, the panel should re-render with the appropriate content. This can be done by the shell calling `refresh()` or by using a resize observer. The important thing is that the panel's JS runs again with the new viewport context.

### 5.5 Remove the `position: fixed` wrapper in condensed mode

When not in fullscreen mode, the `.rail-sheet-wrapper` should use normal flow positioning (its parent's CSS grid handles the layout). Only in fullscreen mode should it switch to `position: fixed`. This can be done with:

```css
.rail-sheet-wrapper:not(.fullscreen) {
  position: relative !important;
  inset: auto !important;
}

.rail-sheet-wrapper.fullscreen {
  position: fixed;
  inset: 0;
}
```

---

## 6. Recommendation

The architecture is **sound for v1** but the accumulated shortcuts (no shared components, CSS-only fullscreen toggle, no re-render, double padding) are causing real bugs. 

**Immediate fix (low effort, high impact):**

1. Remove individual "Open Full" buttons from panels — the shell's header already has one
2. Standardize panel header padding to `14px 16px 10px` across all panels
3. Add a CSS class `.panel-condensed-padding` and `.panel-full-padding` that panels use instead of writing their own padding

**Medium-term fix (moderate effort):**

4. Add `getCondensedContent()` / `getFullContent()` to the panel contract
5. Re-render panels on fullscreen toggle instead of CSS-only show/hide
6. Move `position: fixed` to fullscreen-only in the rail-sheet-wrapper

**Long-term fix (high effort):**

7. Build a shared `PanelHeader` component
8. Extract shared layout into a base module that panels compose instead of building from scratch
