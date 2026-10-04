# Custom SVG Emojis & Weather Icons Guide

This guide explains how custom SVG vector emojis and icons are designed, structured, stored, and integrated into the Trip Dialed application.

---

## 1. Directory Structure & Storage

Custom SVG icons are stored in three synchronized locations:

| Directory | Purpose | Role |
|---|---|---|
| `src/assets/svg/` | Canonical source directory | Commit changes here |
| `assets/svg/` | Root static asset directory | Mirrored for Express `/assets/` server delivery |
| `public/assets/svg/` | Build output directory | Generated / populated during `vite build` |

### Subdirectories by Plugin / Feature Domain:
- `src/assets/svg/` — Core app emojis (gear, map, navigation, stats, UI indicators).
- `src/assets/svg/weather/` — Weather condition icons (`sun`, `partly-cloudy`, `cloud`, `rain`, `heavy-rain`, `snow`, `thunder`, `wind`, `fog`, `hail`, `rainbow`).
- `src/assets/svg/celestial/` — Astronomy & celestial icons (`telescope`, `sunrise`, `sunset`, `aurora`, `meteor-shower`, `solar-eclipse`, `lunar-eclipse`, `full-moon`, `new-moon`, `crescent-moon`, `milky-way`, `constellation`).

---

## 2. Design Standards & Conventions

All custom SVG emojis and icons follow consistent design specifications:

- **ViewBox**: `0 0 512 512`
- **Background**: Rounded squircle (`<rect width="512" height="512" rx="96" fill="url(#...-bg)"/>`) using dark theme gradient `#1e293b` (top-left) to `#0f172a` (bottom-right).
- **Depth & Shadows**: SVG `<filter id="...-sh">` with `feDropShadow` (`dy="14" stdDeviation="16" flood-opacity="0.35"`).
- **Color Palette**: Tailwind / modern hex tokens:
  - Yellows / Amber: `#fef08a`, `#fbbf24`, `#f59e0b`
  - Sky Blues / Ice: `#bae6fd`, `#7dd3fc`, `#38bdf8`, `#0284c7`
  - Emerald / Success: `#34d399`, `#10b981`, `#059669`
  - Slate / Neutrals: `#f8fafc`, `#cbd5e1`, `#94a3b8`, `#475569`
  - Violet / Purple: `#c084fc`, `#a855f7`, `#7e22ce`

---

## 3. How to Add a New SVG Emoji

### Step 1: Create the SVG File
Create the new SVG in the appropriate source directory (e.g. `src/assets/svg/weather/tornado.svg` or `src/assets/svg/campfire.svg`).

Example template:
```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="w-myicon-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <filter id="w-myicon-sh" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#w-myicon-bg)"/>
  <g id="icon-group" filter="url(#w-myicon-sh)">
    <!-- Your vector paths / shapes here -->
  </g>
</svg>
```

---

### Step 2: Register in the Inlined Registry (`src/utils/UiKit.html`)

For widgets requiring **instant, zero-HTTP, sandbox-safe** rendering (e.g., `ForecastWidget`, `ForecastFullWidget`, modals, offline mode):

1. Open `src/utils/UiKit.html` and add your glyph to the central `window.UL_ICONS` map, grouped by domain (the map is deliberately the only place a raw glyph is written):
```javascript
window.UL_ICONS = Object.assign({}, window.UL_ICONS, {
  // ...
  'myicon': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">...</svg>'
});
```
2. Read it through the registry — never re-inline the markup at the call site:
```javascript
((window.UL_ICONS || {}).svgCloudRain || '')
```

> **Superseded.** This step used to name `src/shared/WeatherIcons.mjs` and its
> `_WEATHER_SVGS` / `mapConditionNameToKey` pair. That module was dead: nothing
> imported it, and every consumer had migrated to `window.UL_ICONS`. It was
> removed by `npm run audit:dead-source` (D116), which is why this section now
> points at the real owner instead of a file that no longer exists.

---

### Step 3: Render in UI Components

To render an inline SVG in a component, widget, or panel:

```javascript
// Render as inline SVG string with custom size (e.g. 24px, 38px, 44px)
var iconHtml = getWeatherSvg('snow', 24);
// Returns: <svg width="24" height="24" class="fc-svg-ico" role="img" aria-label="snow" ...>...</svg>

// Insert into DOM element:
slotEl.querySelector('[data-bind="weather-ico"]').innerHTML = iconHtml;
```

---

### Step 4: Mirror Asset Files & Verify

Run synchronization to ensure static files are copied to all build mirrors:

```bash
# 1. Sync src/assets/svg into root assets/ and public/assets/
node -e "const fs = require('fs'); fs.cpSync('src/assets/svg', 'assets/svg', { recursive: true }); fs.cpSync('src/assets/svg', 'public/assets/svg', { recursive: true });"

# 2. Run widget tests and linter
node src/views/widgets/ForecastWidget.tests.js
npm run lint
```
